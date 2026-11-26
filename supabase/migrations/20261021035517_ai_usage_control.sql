begin;
create table public.ai_model_prices (
 id uuid primary key default gen_random_uuid(), version bigint generated always as identity unique,
 provider text not null check(provider in ('lovable','vercel','openai')), model text not null, currency text not null check(currency ~ '^[A-Z]{3}$'),
 input_micros_per_million bigint not null check(input_micros_per_million between 0 and 9007199254740991), output_micros_per_million bigint not null check(output_micros_per_million between 0 and 9007199254740991),
 source text not null check(source in ('manual','provider_catalog')), created_by uuid not null references auth.users(id), created_at timestamptz not null default clock_timestamp()
);
create index ai_price_latest on public.ai_model_prices(provider,model,currency,version desc);
create table public.ai_usage_reservations (
 id uuid primary key default gen_random_uuid(), request_id text not null, actor_id uuid not null references auth.users(id), operation text not null,
 scope jsonb not null, provider text not null, model text not null, config_version bigint not null references public.ai_configurations(version), course_id uuid references public.academy_courses(id),
 request_fingerprint text not null, status text not null default 'reserved' check(status in ('reserved','running','settled','released')),
 estimated_input_tokens integer not null check(estimated_input_tokens>0), max_output_tokens integer not null check(max_output_tokens>=0),
 price_id uuid references public.ai_model_prices(id), currency text not null, reserved_cost_micros bigint check(reserved_cost_micros>=0), estimated_cost_micros bigint check(estimated_cost_micros>=0), budget_charge_micros bigint check(budget_charge_micros>=0),
 usage_day date not null default ((clock_timestamp() at time zone 'America/Sao_Paulo')::date),
 created_at timestamptz not null default clock_timestamp(), lease_expires_at timestamptz not null default clock_timestamp()+interval '5 minutes', started_at timestamptz, settled_at timestamptz, final_fingerprint text,
 unique(actor_id,request_id)
);
create index ai_usage_day_actor on public.ai_usage_reservations(usage_day,actor_id,status);
create index ai_usage_active on public.ai_usage_reservations(status,lease_expires_at) where status in ('reserved','running');
create index ai_usage_minute on public.ai_usage_reservations(created_at) where status<>'released';
create table public.ai_usage_events (
 id uuid primary key default gen_random_uuid(), reservation_id uuid not null unique references public.ai_usage_reservations(id),
 request_id text not null, actor_id uuid not null references auth.users(id), operation text not null, course_id uuid references public.academy_courses(id), provider text not null, model text not null,
 status text not null check(status in ('succeeded','failed')), input_tokens bigint check(input_tokens>=0), output_tokens bigint check(output_tokens>=0), cost_micros bigint check(cost_micros>=0), estimated_cost_micros bigint check(estimated_cost_micros>=0),
 currency text not null, duration_ms bigint not null check(duration_ms>=0), error_code text, created_at timestamptz not null default clock_timestamp()
);
create index ai_usage_events_filter on public.ai_usage_events(created_at,operation,actor_id,course_id);
create table public.ai_audit_events (
 id uuid primary key default gen_random_uuid(), actor_id uuid not null references auth.users(id), request_id text, operation text not null, event text not null, error_code text, created_at timestamptz not null default clock_timestamp()
);
do $$ declare t text; begin
 foreach t in array array['ai_model_prices','ai_usage_reservations','ai_usage_events','ai_audit_events'] loop
   execute format('alter table public.%I enable row level security',t);
   execute format('revoke all on public.%I from public,anon,authenticated',t);
   execute format('grant select on public.%I to authenticated',t);
   execute format('grant select,insert on public.%I to service_role',t);
   execute format('create policy ai_admin_read on public.%I for select to authenticated using(public.has_role(auth.uid(),''admin''))',t);
 end loop;
end $$;
grant update on public.ai_usage_reservations to service_role;
grant usage,select on sequence public.ai_model_prices_version_seq to service_role;
create function private.ai_usage_day(p_at timestamptz) returns date language sql immutable security invoker set search_path='' as $$ select (p_at at time zone 'America/Sao_Paulo')::date $$;
revoke all on function private.ai_usage_day(timestamptz) from public,anon,authenticated;
grant execute on function private.ai_usage_day(timestamptz) to service_role;
create function private.ai_reservation_view(p_row public.ai_usage_reservations) returns jsonb language sql immutable security invoker set search_path='' as $$
 select jsonb_build_object('id',p_row.id,'requestId',p_row.request_id,'actorId',p_row.actor_id,'status',p_row.status,'reservedCostMicros',p_row.reserved_cost_micros,'estimatedCostMicros',p_row.estimated_cost_micros,'currency',p_row.currency,'createdAt',p_row.created_at)
$$;
revoke all on function private.ai_reservation_view(public.ai_usage_reservations) from public,anon,authenticated;
grant execute on function private.ai_reservation_view(public.ai_usage_reservations) to service_role;
create function public.ai_reserve_usage(p_actor uuid,p_request jsonb) returns jsonb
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
 if (p_request->>'provider') is distinct from (d->case when n_output=0 then 'embeddings' else 'generation' end->>'provider') or (p_request->>'model') is distinct from (d->case when n_output=0 then 'embeddings' else 'generation' end->>'model') then raise exception 'INVALID_INPUT'; end if;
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
revoke all on function public.ai_reserve_usage(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ai_reserve_usage(uuid,jsonb) to service_role;
create function public.ai_start_usage(p_id uuid,p_actor uuid) returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ai_usage_reservations; access text; begin
 select * into r from public.ai_usage_reservations where id=p_id and actor_id=p_actor for update;
 if not found or r.status<>'reserved' or r.lease_expires_at<=clock_timestamp() then return false; end if;
 if r.config_version<>(select version from private.ai_config_state where id) then raise exception 'CONFLICT'; end if;
 access:=case when r.operation='test_connection' then 'admin' when r.operation in ('generate_exercise','generate_exam','analyze_attempt','analyze_answers','create_review','extract_material','index_content') then 'teach' else 'read' end;
 if not public.academy_authorize_scope(p_actor,r.scope,access) then raise exception 'FORBIDDEN'; end if;
 update public.ai_usage_reservations set status='running',started_at=clock_timestamp(),lease_expires_at=clock_timestamp()+interval '5 minutes' where id=p_id;
 insert into public.ai_audit_events(actor_id,request_id,operation,event) values(r.actor_id,r.request_id,r.operation,'started');
 return true;
end $$;
revoke all on function public.ai_start_usage(uuid,uuid) from public,anon,authenticated;
grant execute on function public.ai_start_usage(uuid,uuid) to service_role;
create function public.ai_release_usage(p_id uuid) returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ai_usage_reservations; begin
 select * into r from public.ai_usage_reservations where id=p_id for update;
 if not found then raise exception 'INVALID_INPUT'; end if;
 if r.status='released' then return true; end if;
 if r.status<>'reserved' then raise exception 'CONFLICT'; end if;
 update public.ai_usage_reservations set status='released',settled_at=clock_timestamp() where id=p_id;
 insert into public.ai_audit_events(actor_id,request_id,operation,event) values(r.actor_id,r.request_id,r.operation,'released_before_send');
 return true;
end $$;
revoke all on function public.ai_release_usage(uuid) from public,anon,authenticated;
grant execute on function public.ai_release_usage(uuid) to service_role;
create function public.ai_set_model_price(p_actor uuid,p_price jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare p public.ai_model_prices; v_input bigint; v_output bigint; begin
 perform private.ai_assert_admin(p_actor);
 v_input:=(p_price->>'inputMicrosPerMillion')::bigint; v_output:=(p_price->>'outputMicrosPerMillion')::bigint;
 if v_input is null or v_output is null or v_input<0 or v_output<0 or length(p_price->>'model') not between 1 and 200 then raise exception 'INVALID_INPUT'; end if;
 perform pg_advisory_xact_lock(hashtextextended('vyron-ai-prices',0));
 select * into p from public.ai_model_prices where provider=p_price->>'provider' and model=p_price->>'model' and currency=p_price->>'currency' order by version desc limit 1;
 if p.id is not null and p.input_micros_per_million=v_input and p.output_micros_per_million=v_output and p.source=p_price->>'source' then return jsonb_build_object('id',p.id); end if;
 insert into public.ai_model_prices(provider,model,currency,input_micros_per_million,output_micros_per_million,source,created_by)
 values(p_price->>'provider',p_price->>'model',p_price->>'currency',v_input,v_output,p_price->>'source',p_actor) returning * into p;
 insert into public.ai_audit_events(actor_id,operation,event) values(p_actor,'set_model_price','price_version_created');
 return jsonb_build_object('id',p.id);
exception when invalid_text_representation or check_violation or numeric_value_out_of_range then raise exception 'INVALID_INPUT';
end $$;
revoke all on function public.ai_set_model_price(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ai_set_model_price(uuid,jsonb) to service_role;

create function public.ai_settle_usage(p_id uuid,p_actual jsonb) returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ai_usage_reservations; p public.ai_model_prices; v_in bigint; v_out bigint; v_cost bigint; v_estimated bigint; v_duration bigint; v_hash text; v_status text; v_code text;
begin
 perform pg_advisory_xact_lock(hashtextextended('vyron-ai-usage',0));
 select * into r from public.ai_usage_reservations where id=p_id for update;
 if not found then raise exception 'INVALID_INPUT'; end if;
 v_hash:=encode(sha256(convert_to(p_actual::text,'UTF8')),'hex');
 if r.status='settled' then
   if r.final_fingerprint<>v_hash then raise exception 'CONFLICT'; end if;
   return true;
 end if;
 if r.status<>'running' then raise exception 'CONFLICT'; end if;
 v_in:=(p_actual->>'inputTokens')::bigint; v_out:=(p_actual->>'outputTokens')::bigint; v_cost:=(p_actual->>'costMicros')::bigint;
 v_duration:=(p_actual->>'durationMs')::bigint; v_status:=p_actual->>'status'; v_code:=p_actual->>'errorCode';
 if v_in<0 or v_out<0 or v_cost<0 or v_duration is null or v_duration<0 or v_status not in ('succeeded','failed') or v_status is null or (v_code is not null and v_code !~ '^[A-Z_]{1,40}$') then raise exception 'INVALID_INPUT'; end if;
 select * into p from public.ai_model_prices where id=r.price_id;
 if p.id is not null and (v_in is not null or p.input_micros_per_million=0) and (v_out is not null or p.output_micros_per_million=0) then
   v_estimated:=ceil((coalesce(v_in,0)::numeric*p.input_micros_per_million+coalesce(v_out,0)::numeric*p.output_micros_per_million)/1000000)::bigint;
 end if;
 update public.ai_usage_reservations set status='settled',settled_at=clock_timestamp(),final_fingerprint=v_hash,budget_charge_micros=coalesce(v_cost,v_estimated,r.reserved_cost_micros) where id=p_id;
 insert into public.ai_usage_events(reservation_id,request_id,actor_id,operation,course_id,provider,model,status,input_tokens,output_tokens,cost_micros,estimated_cost_micros,currency,duration_ms,error_code,created_at)
 values(r.id,r.request_id,r.actor_id,r.operation,r.course_id,r.provider,r.model,v_status,v_in,v_out,v_cost,v_estimated,r.currency,v_duration,v_code,r.created_at);
 insert into public.ai_audit_events(actor_id,request_id,operation,event,error_code) values(r.actor_id,r.request_id,r.operation,'settled_'||v_status,v_code);
 return true;
exception when invalid_text_representation or numeric_value_out_of_range or check_violation then raise exception 'INVALID_INPUT';
end $$;
revoke all on function public.ai_settle_usage(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ai_settle_usage(uuid,jsonb) to service_role;
create function private.ai_usage_event_view(e public.ai_usage_events) returns jsonb language sql immutable security invoker set search_path='' as $$
 select jsonb_build_object('id',e.id,'requestId',e.request_id,'actorId',e.actor_id,'operation',e.operation,'courseId',e.course_id,'provider',e.provider,'model',e.model,'status',e.status,
 'inputTokens',e.input_tokens,'outputTokens',e.output_tokens,'costMicros',e.cost_micros,'estimatedCostMicros',e.estimated_cost_micros,'currency',e.currency,'durationMs',e.duration_ms,'errorCode',e.error_code,'createdAt',e.created_at)
$$;
revoke all on function private.ai_usage_event_view(public.ai_usage_events) from public,anon,authenticated;
grant execute on function private.ai_usage_event_view(public.ai_usage_events) to service_role;
create function public.ai_usage_metrics(p_actor uuid,p_filter jsonb) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_from timestamptz; v_to timestamptz; v_actor uuid; v_course uuid; v_operation text; v_request text; v_limit integer; result jsonb;
begin
 perform private.ai_assert_admin(p_actor);
 v_from:=(p_filter->>'from')::timestamptz; v_to:=(p_filter->>'to')::timestamptz;
 v_actor:=(p_filter->>'actorId')::uuid; v_course:=(p_filter->>'courseId')::uuid; v_operation:=p_filter->>'operation'; v_request:=p_filter->>'requestId'; v_limit:=coalesce((p_filter->>'limit')::integer,50);
 if v_from is null or v_to is null or v_to<=v_from or v_limit not between 1 and 100 then raise exception 'INVALID_INPUT'; end if;
 with events as materialized(select e.* from public.ai_usage_events e where e.created_at>=v_from and e.created_at<v_to
 and (v_actor is null or e.actor_id=v_actor) and (v_course is null or e.course_id=v_course) and (v_operation is null or e.operation=v_operation) and (v_request is null or e.request_id=v_request)),
 reservations as materialized(select r.* from public.ai_usage_reservations r where r.status<>'released' and r.created_at>=v_from and r.created_at<v_to
 and (v_actor is null or r.actor_id=v_actor) and (v_course is null or r.course_id=v_course) and (v_operation is null or r.operation=v_operation) and (v_request is null or r.request_id=v_request)),
 currencies as (select e.currency,case when count(e.cost_micros)=count(*) then sum(e.cost_micros) end cost,case when count(e.estimated_cost_micros)=count(*) then sum(e.estimated_cost_micros) end estimate from events e group by e.currency),
 totals as (select count(*) n,count(input_tokens) ni,sum(input_tokens) si,count(output_tokens) no,sum(output_tokens) so,count(cost_micros) nc,sum(cost_micros) sc,count(estimated_cost_micros) ne,sum(estimated_cost_micros) se,count(distinct currency) currencies from events)
 select jsonb_build_object(
 'requestCount',(select count(*) from reservations where started_at is not null),
 'successCount',(select count(*) from events where status='succeeded'),'failureCount',(select count(*) from events where status='failed'),
 'activeCount',(select count(*) from reservations where status in ('reserved','running')),
 'inputTokens',case when t.n=0 then 0 when t.ni=t.n then t.si end,'outputTokens',case when t.n=0 then 0 when t.no=t.n then t.so end,
 'costMicros',case when t.n=0 then 0 when t.nc=t.n and t.currencies=1 then t.sc end,'estimatedCostMicros',case when t.n=0 then 0 when t.ne=t.n and t.currencies=1 then t.se end,
 'unknownUsageCount',(select count(*) from events where input_tokens is null or output_tokens is null),
 'currencies',coalesce((select jsonb_agg(jsonb_build_object('currency',c.currency,'costMicros',c.cost,'estimatedCostMicros',c.estimate) order by c.currency) from currencies c),'[]'::jsonb),
 'events',coalesce((select jsonb_agg(private.ai_usage_event_view(e) order by e.created_at desc,e.id) from (select * from events order by created_at desc,id limit v_limit) e),'[]'::jsonb)
 ) into result from totals t;
 return result;
end $$;
revoke all on function public.ai_usage_metrics(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ai_usage_metrics(uuid,jsonb) to service_role;
commit;
