begin;
create extension if not exists vector with schema extensions;
create table public.ai_content_indexes (
 id uuid primary key default gen_random_uuid(),job_id uuid not null unique references public.ai_jobs(id),course_id uuid not null references public.academy_courses(id),config_version bigint not null references public.ai_configurations(version),provider text not null check(provider in ('openai','vercel','lovable')),model text not null,dimension integer not null check(dimension between 1 and 16000),fingerprint text not null,expected_chunks integer not null check(expected_chunks between 1 and 20000),status text not null default 'building' check(status in ('building','ready')),active boolean not null default false,created_at timestamptz not null default clock_timestamp(),activated_at timestamptz,
 unique(id,dimension),check(not active or status='ready')
);
create unique index ai_one_active_content_index on public.ai_content_indexes(course_id) where active;
create table private.ai_index_manifests(index_id uuid primary key references public.ai_content_indexes(id),plan jsonb not null check(pg_column_size(plan)<=16777216));
alter table private.ai_index_manifests enable row level security;
revoke all on private.ai_index_manifests from public,anon,authenticated;
grant all on private.ai_index_manifests to service_role;
create table public.ai_content_chunks (
 index_id uuid not null,chunk_key text not null check(chunk_key ~ '^[a-f0-9]{64}$'),dimension integer not null,lesson_id uuid not null,lesson_version integer not null,material_id uuid,source_id text not null,source_hash text not null,text text not null check(length(text) between 1 and 1200),embedding extensions.vector not null,
 primary key(index_id,chunk_key), foreign key(index_id,dimension) references public.ai_content_indexes(id,dimension),foreign key(lesson_id,lesson_version) references public.academy_lesson_versions(lesson_id,version),check(extensions.vector_dims(embedding)=dimension),check((embedding operator(extensions.<#>) embedding)<0)
);
create index ai_content_chunks_lesson on public.ai_content_chunks(index_id,lesson_id);
alter table public.ai_content_indexes enable row level security;
alter table public.ai_content_chunks enable row level security;
revoke all on public.ai_content_indexes,public.ai_content_chunks from public,anon,authenticated;
grant select on public.ai_content_indexes,public.ai_content_chunks to authenticated;
grant all on public.ai_content_indexes,public.ai_content_chunks to service_role;
create policy authorized_content_index on public.ai_content_indexes for select to authenticated using(private.academy_course_access((select auth.uid()),course_id,null,false));
create function private.ai_source_current(p_actor uuid,p_source jsonb) returns boolean language plpgsql stable security definer set search_path='' as $$
declare l public.academy_lessons; actual_hash text; mid uuid; begin
 if p_actor is distinct from auth.uid() and current_setting('role',true)<>'service_role' then return false; end if;
 select * into l from public.academy_lessons where id=(p_source->>'lessonId')::uuid and version=(p_source->>'lessonVersion')::integer and status='published';
 if l.id is null or not public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',l.course_id,'classId',l.class_id,'lessonIds',jsonb_build_array(l.id)),'read') then return false; end if;
 mid:=(p_source->>'materialId')::uuid;
 if mid is not null then
  return exists(select 1 from public.ai_material_sources s join public.academy_materials m on m.id=s.material_id where s.id=p_source->>'id' and s.content_hash=p_source->>'contentHash' and s.material_id=mid and s.lesson_id=l.id and s.lesson_version=l.version and m.removed_at is null and m.extraction_status='ready');
 end if;
 if p_source->>'id' like '%:body:%' then actual_hash:=encode(sha256(convert_to(l.body,'UTF8')),'hex');
 elsif p_source->>'id' like '%:transcript:%' then actual_hash:=encode(sha256(convert_to(l.transcript,'UTF8')),'hex'); else return false; end if;
 return actual_hash=p_source->>'contentHash' and p_source->>'id'='lesson:'||l.id::text||':'||l.version::text||':'||case when p_source->>'id' like '%:body:%' then 'body' else 'transcript' end||':'||actual_hash;
exception when invalid_text_representation then return false;
end $$;
revoke all on function private.ai_source_current(uuid,jsonb) from public,anon;
grant execute on function private.ai_source_current(uuid,jsonb) to authenticated,service_role;
create policy authorized_current_content_chunk on public.ai_content_chunks for select to authenticated using(exists(select 1 from public.ai_content_indexes i where i.id=index_id and i.active) and private.ai_source_current((select auth.uid()),jsonb_build_object('id',source_id,'lessonId',lesson_id,'lessonVersion',lesson_version,'materialId',material_id,'contentHash',source_hash)));
create function public.ai_course_fingerprint(p_actor uuid,p_course uuid) returns text language plpgsql stable security invoker set search_path='' as $$
declare doc text; begin
 if not public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',p_course,'lessonIds','[]'::jsonb),'teach') then raise exception 'FORBIDDEN'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'version',l.version,'materials',(select coalesce(jsonb_agg(jsonb_build_array(m.id,m.content_hash) order by m.id),'[]') from public.academy_materials m where m.lesson_id=l.id and m.lesson_version=l.version and m.extraction_status='ready' and m.removed_at is null)) order by l.id),'[]')::text into doc from public.academy_lessons l where l.course_id=p_course and l.status='published';
 return encode(sha256(convert_to(doc,'UTF8')),'hex');
end $$;
create function public.ai_index_manifest(p_actor uuid,p_job uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare i public.ai_content_indexes; begin
 select * into i from public.ai_content_indexes where job_id=p_job;
 if i.id is null then return null; end if;
 if not exists(select 1 from public.ai_jobs where id=p_job and actor_id=p_actor and operation='index_content') or not public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',i.course_id,'lessonIds','[]'::jsonb),'teach') then raise exception 'FORBIDDEN'; end if;
 return jsonb_build_object('index',to_jsonb(i),'plan',(select plan from private.ai_index_manifests where index_id=i.id),'completed',coalesce((select jsonb_agg(chunk_key) from public.ai_content_chunks where index_id=i.id),'[]'::jsonb));
end $$;
create function public.ai_prepare_content_index(p_actor uuid,p_job uuid,p_fingerprint text,p_plan jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.ai_jobs; d jsonb; i public.ai_content_indexes; s jsonb; ch jsonb; source jsonb; begin
 perform pg_advisory_xact_lock(hashtextextended('content-index-job:'||p_job::text,0));
 select * into j from public.ai_jobs where id=p_job and actor_id=p_actor and operation='index_content' and status='running';
 if j.id is null or not public.academy_authorize_scope(p_actor,j.scope,'teach') then raise exception 'FORBIDDEN'; end if;
 if exists(select 1 from public.ai_content_indexes where job_id=p_job) then return public.ai_index_manifest(p_actor,p_job); end if;
 if j.config_version<>(select version from private.ai_config_state where id) or public.ai_course_fingerprint(p_actor,(j.scope->>'courseId')::uuid)<>p_fingerprint then raise exception 'CONFLICT'; end if;
 select document into d from public.ai_configurations where version=j.config_version;
 if jsonb_array_length(p_plan->'sources') not between 1 and 1000 or jsonb_array_length(p_plan->'chunks') not between 1 and 20000 or pg_column_size(p_plan)>16777216 then raise exception 'LIMIT_REACHED'; end if;
 for s in select value from jsonb_array_elements(p_plan->'sources') loop
  if not private.ai_source_current(p_actor,s) or not exists(select 1 from public.academy_lessons where id=(s->>'lessonId')::uuid and course_id=(j.scope->>'courseId')::uuid) or encode(sha256(convert_to(s->>'text','UTF8')),'hex')<>s->>'contentHash' then raise exception 'CONFLICT'; end if;
 end loop;
 for ch in select value from jsonb_array_elements(p_plan->'chunks') loop
  select value into source from jsonb_array_elements(p_plan->'sources') where value->>'id'=ch->>'sourceId';
  if source is null or length(ch->>'text') not between 1 and 1200 or position((ch->>'text') in (source->>'text'))=0 or ch->>'key' !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_INPUT'; end if;
 end loop;
 if (select count(distinct value->>'key') from jsonb_array_elements(p_plan->'chunks'))<>jsonb_array_length(p_plan->'chunks') then raise exception 'INVALID_INPUT'; end if;
 insert into public.ai_content_indexes(job_id,course_id,config_version,provider,model,dimension,fingerprint,expected_chunks) values(j.id,(j.scope->>'courseId')::uuid,j.config_version,d->'embeddings'->>'provider',d->'embeddings'->>'model',(d->'embeddings'->>'dimension')::integer,p_fingerprint,jsonb_array_length(p_plan->'chunks')) returning * into i;
 insert into private.ai_index_manifests(index_id,plan) values(i.id,p_plan); return public.ai_index_manifest(p_actor,p_job);
end $$;
create function public.ai_save_content_chunk(p_actor uuid,p_job uuid,p_key text,p_vector extensions.vector,p_token uuid) returns void language plpgsql security invoker set search_path='' as $$
declare i public.ai_content_indexes; plan jsonb; chunk jsonb; source jsonb; begin
 select * into i from public.ai_content_indexes where job_id=p_job;
 if i.id is null or i.status<>'building' or not exists(select 1 from public.ai_jobs where id=p_job and actor_id=p_actor and status='running' and execution_token=p_token and lease_expires_at>clock_timestamp()) or not public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',i.course_id,'lessonIds','[]'::jsonb),'teach') then raise exception 'FORBIDDEN'; end if;
 select m.plan into plan from private.ai_index_manifests m where index_id=i.id;
 select value into chunk from jsonb_array_elements(plan->'chunks') where value->>'key'=p_key;
 select value into source from jsonb_array_elements(plan->'sources') where value->>'id'=chunk->>'sourceId';
 if source is null or not private.ai_source_current(p_actor,source) then raise exception 'CONFLICT'; end if;
 if extensions.vector_dims(p_vector)<>i.dimension or (p_vector operator(extensions.<#>) p_vector)>=0 then raise exception 'INVALID_OUTPUT'; end if;
 insert into public.ai_content_chunks(index_id,chunk_key,dimension,lesson_id,lesson_version,material_id,source_id,source_hash,text,embedding) values(i.id,p_key,i.dimension,(source->>'lessonId')::uuid,(source->>'lessonVersion')::integer,(source->>'materialId')::uuid,source->>'id',source->>'contentHash',chunk->>'text',p_vector) on conflict(index_id,chunk_key) do nothing;
end $$;
create function public.ai_activate_content_index(p_actor uuid,p_job uuid,p_token uuid) returns uuid language plpgsql security invoker set search_path='' as $$
declare i public.ai_content_indexes; s jsonb; begin
 select * into i from public.ai_content_indexes where job_id=p_job;
 if i.id is null or not exists(select 1 from public.ai_jobs where id=p_job and actor_id=p_actor and status='running' and execution_token=p_token and lease_expires_at>clock_timestamp()) or not public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',i.course_id,'lessonIds','[]'::jsonb),'teach') then raise exception 'FORBIDDEN'; end if;
 perform pg_advisory_xact_lock(hashtextextended('content-index-course:'||i.course_id::text,0));
 select * into i from public.ai_content_indexes where id=i.id for update;
 if i.status='ready' and i.active then return i.id; end if;
 if i.config_version<>(select version from private.ai_config_state where id) or i.fingerprint<>public.ai_course_fingerprint(p_actor,i.course_id) then raise exception 'CONFLICT'; end if;
 if (select count(*) from public.ai_content_chunks where index_id=i.id)<>i.expected_chunks then raise exception 'INDEX_NOT_READY'; end if;
 for s in select value from private.ai_index_manifests m,jsonb_array_elements(m.plan->'sources') where m.index_id=i.id loop if not private.ai_source_current(p_actor,s) then raise exception 'CONFLICT'; end if; end loop;
 update public.ai_content_indexes set active=false where course_id=i.course_id and active;
 update public.ai_content_indexes set status='ready',active=true,activated_at=clock_timestamp() where id=i.id; return i.id;
end $$;
create function private.ai_assert_search_enabled() returns void language plpgsql stable security definer set search_path='' as $$
declare d jsonb; begin
 select c.document into d from public.ai_configurations c join private.ai_config_state s on s.version=c.version where s.id;
 if not coalesce((d->>'enabled')::boolean,false) then raise exception 'AI_DISABLED'; end if;
 if not coalesce((d->'permissions'->>'search_lessons')::boolean,false) then raise exception 'TOOL_DISABLED'; end if;
 if d->'connection'->>'status'<>'ok' then raise exception 'PROVIDER_UNAVAILABLE'; end if;
end $$;
revoke all on function private.ai_assert_search_enabled() from public,anon;
grant execute on function private.ai_assert_search_enabled() to authenticated,service_role;
create function public.ai_index_progress(p_actor uuid,p_job uuid,p_token uuid,p_progress integer) returns void language plpgsql security invoker set search_path='' as $$
declare j public.ai_jobs; begin
 select * into j from public.ai_jobs where id=p_job for update;
 if j.actor_id<>p_actor or j.operation<>'index_content' or j.status<>'running' or j.execution_token is distinct from p_token or j.lease_expires_at<=clock_timestamp() or j.config_version<>(select version from private.ai_config_state where id) then raise exception 'CONFLICT'; end if;
 if not public.academy_authorize_scope(p_actor,j.scope,'teach') then raise exception 'FORBIDDEN'; end if;
 if p_progress not between 10 and 99 then raise exception 'INVALID_INPUT'; end if;
 update public.ai_jobs set progress=greatest(progress,p_progress),lease_expires_at=clock_timestamp()+interval '10 minutes' where id=p_job;
end $$;
revoke all on function public.ai_index_progress(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.ai_index_progress(uuid,uuid,uuid,integer) to service_role;
create function private.ai_search_rows(p_actor uuid,p_index uuid,p_vector extensions.vector,p_limit integer) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare i public.ai_content_indexes; result jsonb; begin
 perform private.ai_assert_search_enabled();
 if p_actor is distinct from auth.uid() and current_setting('role',true)<>'service_role' then raise exception 'FORBIDDEN'; end if;
 if p_limit not between 1 and 20 then raise exception 'INVALID_INPUT'; end if;
 select * into i from public.ai_content_indexes where id=p_index and active;
 if i.id is null then raise exception 'INDEX_NOT_READY'; end if;
 if not public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',i.course_id,'lessonIds','[]'::jsonb),'read') then raise exception 'FORBIDDEN'; end if;
 if extensions.vector_dims(p_vector)<>i.dimension or (p_vector operator(extensions.<#>) p_vector)>=0 then raise exception 'INVALID_INPUT'; end if;
 with authorized as materialized (
  select c.*,l.title,l.course_id from public.ai_content_chunks c join public.academy_lessons l on l.id=c.lesson_id
  where c.index_id=i.id and private.ai_source_current(p_actor,jsonb_build_object('id',c.source_id,'lessonId',c.lesson_id,'lessonVersion',c.lesson_version,'materialId',c.material_id,'contentHash',c.source_hash))
 ), ranked as (select *,1-(embedding operator(extensions.<=>) p_vector) as similarity from authorized), per_lesson as (select distinct on(lesson_id) * from ranked where similarity>=0.2 order by lesson_id,similarity desc,chunk_key), chosen as (select * from per_lesson order by similarity desc,lesson_id limit p_limit)
 select coalesce(jsonb_agg(jsonb_build_object('lessonId',lesson_id,'courseId',course_id,'title',title,'reason',left(text,500),'sourceIds',jsonb_build_array(source_id),'url','/aula/'||lesson_id::text,'score',similarity) order by similarity desc,lesson_id),'[]'::jsonb) into result from chosen;
 return result;
end $$;
revoke all on function private.ai_search_rows(uuid,uuid,extensions.vector,integer) from public,anon;
grant execute on function private.ai_search_rows(uuid,uuid,extensions.vector,integer) to authenticated,service_role;
create function public.ai_search_content(p_index uuid,p_vector extensions.vector,p_limit integer default 10) returns jsonb language sql stable security invoker set search_path='' as $$ select private.ai_search_rows((select auth.uid()),p_index,p_vector,p_limit) $$;
revoke all on function public.ai_search_content(uuid,extensions.vector,integer) from public,anon;
grant execute on function public.ai_search_content(uuid,extensions.vector,integer) to authenticated;
create function public.ai_search_content_worker(p_actor uuid,p_index uuid,p_vector extensions.vector,p_limit integer default 10) returns jsonb language sql stable security invoker set search_path='' as $$ select private.ai_search_rows(p_actor,p_index,p_vector,p_limit) $$;
do $$ declare signature text; begin
 foreach signature in array array['public.ai_course_fingerprint(uuid,uuid)','public.ai_index_manifest(uuid,uuid)','public.ai_prepare_content_index(uuid,uuid,text,jsonb)','public.ai_save_content_chunk(uuid,uuid,text,extensions.vector,uuid)','public.ai_activate_content_index(uuid,uuid,uuid)','public.ai_search_content_worker(uuid,uuid,extensions.vector,integer)'] loop
 execute 'revoke all on function '||signature||' from public,anon,authenticated'; execute 'grant execute on function '||signature||' to service_role'; end loop;
end $$;
create function private.ai_freeze_content_chunk() returns trigger language plpgsql set search_path='' as $$ begin raise exception 'CONFLICT'; end $$;
create trigger immutable_content_chunk before update or delete on public.ai_content_chunks for each row execute function private.ai_freeze_content_chunk();
create function private.ai_freeze_index_identity() returns trigger language plpgsql set search_path='' as $$ begin
 if tg_op='DELETE' or (to_jsonb(new)-array['active','status','activated_at']) is distinct from (to_jsonb(old)-array['active','status','activated_at']) or (old.status='ready' and new.status<>'ready') then raise exception 'CONFLICT'; end if;
 return new;
end $$;
create trigger immutable_index_identity before update or delete on public.ai_content_indexes for each row execute function private.ai_freeze_index_identity();
create or replace function public.ai_reserve_usage(p_actor uuid,p_request jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare v bigint; d jsonb; r public.ai_usage_reservations; price public.ai_model_prices; op text; access text; fingerprint text; today date; v_currency text; cost bigint; held bigint; requested bigint; n_input integer; n_output integer; course uuid;
begin
 select version into v from private.ai_config_state where id for share;
 if v<>(p_request->>'configVersion')::bigint then raise exception 'CONFLICT'; end if;
 select document into d from public.ai_configurations where version=v;
 op:=p_request->>'operation';
 if op not in ('search_lessons','search_materials','generate_exercise','generate_exam','analyze_attempt','analyze_answers','recommend_content','read_student_context','read_progress','read_grades','read_plan','support_chat','create_ticket','create_review','test_connection','extract_material','index_content') then raise exception 'INVALID_INPUT'; end if;
 access:=case when op='test_connection' then 'admin' when op in ('generate_exercise','generate_exam','analyze_attempt','analyze_answers','create_review','extract_material','index_content') then 'teach' else 'read' end;
 if not public.academy_authorize_scope(p_actor,p_request->'scope',access) then raise exception 'FORBIDDEN'; end if;
 if op<>'test_connection' and not coalesce((d->>'enabled')::boolean,false) then raise exception 'AI_DISABLED'; end if;
 if d->'permissions' ? op and not coalesce((d->'permissions'->>op)::boolean,false) then raise exception 'TOOL_DISABLED'; end if;
 n_input:=(p_request->>'estimatedInputTokens')::integer; n_output:=(p_request->>'maxOutputTokens')::integer;
 if n_input<=0 or n_input>(d->'limits'->>'maxInputTokens')::integer or n_output<0 or n_output>(d->'limits'->>'maxOutputTokens')::integer then raise exception 'LIMIT_REACHED'; end if;
 if (p_request->>'provider') is distinct from (d->case when n_output=0 then 'embeddings' else 'generation' end->>'provider') or (p_request->>'model') is distinct from (d->case when n_output=0 then 'embeddings' else 'generation' end->>'model') then
  if n_output<>0 or op not in ('search_lessons','search_materials','recommend_content','support_chat') or not exists(select 1 from public.ai_content_indexes idx where idx.id=(p_request->>'contentIndexId')::uuid and idx.active and idx.status='ready' and idx.provider=p_request->>'provider' and idx.model=p_request->>'model' and public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',idx.course_id,'lessonIds','[]'::jsonb),'read')) then raise exception 'INVALID_INPUT'; end if;
 end if;
 if length(p_request->>'requestId') not between 8 and 200 then raise exception 'INVALID_INPUT'; end if;
 perform pg_advisory_xact_lock(hashtextextended('vyron-ai-usage',0));
 fingerprint:=encode(sha256(convert_to(p_request::text,'UTF8')),'hex');
 select * into r from public.ai_usage_reservations where actor_id=p_actor and request_id=p_request->>'requestId';
 if found then
   if r.request_fingerprint<>fingerprint then raise exception 'CONFLICT'; end if;
   return private.ai_reservation_view(r);
 end if;
 update public.ai_usage_reservations set status='released',settled_at=clock_timestamp() where status='reserved' and lease_expires_at<=clock_timestamp();
 today:=private.ai_usage_day(clock_timestamp()); v_currency:=d->'limits'->>'currency';
 if (select count(*) from public.ai_usage_reservations where usage_day=today and status<>'released')>=(d->'limits'->>'globalDailyRequests')::bigint
 or (select count(*) from public.ai_usage_reservations where usage_day=today and actor_id=p_actor and status<>'released')>=(d->'limits'->>'userDailyRequests')::bigint
 or (select count(*) from public.ai_usage_reservations where status<>'released' and created_at>=clock_timestamp()-interval '1 minute')>=(d->'limits'->>'requestsPerMinute')::bigint
 or (select count(*) from public.ai_usage_reservations where status in ('reserved','running') and lease_expires_at>clock_timestamp())>=(d->'limits'->>'maxConcurrent')::bigint then raise exception 'LIMIT_REACHED'; end if;
 select * into price from public.ai_model_prices where provider=p_request->>'provider' and model=p_request->>'model' and ai_model_prices.currency=v_currency order by version desc limit 1;
 if price.id is not null then cost:=ceil((n_input::numeric*price.input_micros_per_million+n_output::numeric*price.output_micros_per_million)/1000000)::bigint; end if;
 requested:=(p_request->>'reservedCostMicros')::bigint;
 if requested is not null and (cost is null or requested<cost) then raise exception 'INVALID_INPUT'; end if;
 held:=coalesce(requested,cost);
 if held>9007199254740991 then raise exception 'INVALID_INPUT'; end if;
 if d->'limits'->>'dailyBudgetMicros' is not null then
   if held is null or exists(select 1 from public.ai_usage_reservations x where x.usage_day=today and x.status<>'released' and (x.currency<>v_currency or coalesce(x.budget_charge_micros,x.reserved_cost_micros) is null))
   or coalesce((select sum(coalesce(x.budget_charge_micros,x.reserved_cost_micros)) from public.ai_usage_reservations x where x.usage_day=today and x.status<>'released'),0)+held>(d->'limits'->>'dailyBudgetMicros')::bigint then raise exception 'LIMIT_REACHED'; end if;
 end if;
 course:=(p_request->'scope'->>'courseId')::uuid;
 insert into public.ai_usage_reservations(request_id,actor_id,operation,scope,provider,model,config_version,course_id,request_fingerprint,estimated_input_tokens,max_output_tokens,price_id,currency,reserved_cost_micros,estimated_cost_micros,usage_day)
 values(p_request->>'requestId',p_actor,op,p_request->'scope',p_request->>'provider',p_request->>'model',v,course,fingerprint,n_input,n_output,price.id,v_currency,held,cost,today) returning * into r;
 insert into public.ai_audit_events(actor_id,request_id,operation,event) values(p_actor,r.request_id,op,'reserved');
 return private.ai_reservation_view(r);
exception when invalid_text_representation or numeric_value_out_of_range or foreign_key_violation then raise exception 'INVALID_INPUT';
end $$;
revoke select on public.ai_jobs from authenticated;
grant select(id,actor_id,operation,scope,config_version,status,progress,attempt_count,result_ref,run_id,error_code,created_at,finished_at) on public.ai_jobs to authenticated;
commit;
