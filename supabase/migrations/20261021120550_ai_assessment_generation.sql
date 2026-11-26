begin;
create or replace function public.assessment_save_draft(p_actor uuid,p_doc jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare old public.assessment_drafts; v_id uuid; root uuid; rev integer; doc jsonb; parent uuid; s jsonb; text_value text; hash text; snap jsonb; material public.academy_materials; expected_id text;
begin
 v_id:=(p_doc->>'id')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('assessment-draft:'||v_id::text,0));
 select * into old from public.assessment_drafts where id=v_id for update;
 if found and not private.assessment_teacher(p_actor,v_id) then raise exception 'FORBIDDEN'; end if;
 if old.id is not null and old.revision<>(p_doc->>'revision')::integer then raise exception 'CONFLICT'; end if;
 if old.id is null and (p_doc->>'revision')::integer<>0 then raise exception 'CONFLICT'; end if;
 if not public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',p_doc->'courseId','classId',p_doc->'classId','lessonIds',p_doc->'lessonIds'),'teach') then raise exception 'FORBIDDEN'; end if;
 if pg_column_size(p_doc)>2097152 or jsonb_array_length(p_doc->'questions') not between 1 and 60 or jsonb_array_length(p_doc->'sources') not between 1 and 1000 then raise exception 'INVALID_INPUT'; end if;
 for s in select value from jsonb_array_elements(p_doc->'sources') loop
   if not p_doc->'lessonIds' ? (s->>'lessonId') then raise exception 'INVALID_INPUT'; end if;
   if s->>'materialId' is not null then
     select * into material from public.academy_materials where id=(s->>'materialId')::uuid and lesson_id=(s->>'lessonId')::uuid and lesson_version=(s->>'lessonVersion')::integer and extraction_status='ready';
     if not found then raise exception 'INVALID_INPUT'; end if;
     select (value->>'text') into text_value from jsonb_array_elements(material.extracted_text->'pages') where (value->>'page')::integer=(s->>'page')::integer;
     hash:=encode(sha256(convert_to(text_value,'UTF8')),'hex');
     expected_id:='material:'||material.id::text||':'||material.lesson_version::text||':'||(s->>'page')||':'||hash;
   else
     select snapshot into snap from public.academy_lesson_versions where lesson_id=(s->>'lessonId')::uuid and version=(s->>'lessonVersion')::integer;
     if not found then raise exception 'INVALID_INPUT'; end if;
     text_value:=case when s->>'id' like '%:body:%' then (snap->>'body') when s->>'id' like '%:transcript:%' then (snap->>'transcript') else null end;
     hash:=encode(sha256(convert_to(text_value,'UTF8')),'hex');
     expected_id:='lesson:'||(s->>'lessonId')||':'||(s->>'lessonVersion')||':'||case when s->>'id' like '%:body:%' then 'body' else 'transcript' end||':'||hash;
   end if;
   if text_value is null or text_value='' or s->>'text' is distinct from text_value or s->>'contentHash' is distinct from hash or s->>'id' is distinct from expected_id then raise exception 'INVALID_INPUT'; end if;
 end loop;
 root:=coalesce(old.root_id,v_id); rev:=coalesce(old.revision,0)+1;
 if old.state in ('published','archived') then
   select id into parent from public.assessment_student_versions where draft_id=old.id;
   v_id:=gen_random_uuid(); rev:=1;
 end if;
 if (old.id is null or old.state not in ('published','archived')) and p_doc->>'state' not in ('draft','in_review') then raise exception 'INVALID_INPUT'; end if;
 doc:=p_doc||jsonb_build_object('id',v_id,'revision',rev,'state',case when old.state in ('published','archived') then 'draft' else p_doc->>'state' end,'parentVersionId',coalesce(parent,(old.doc->>'parentVersionId')::uuid),'origin',old.doc->'origin');
 insert into public.assessment_drafts(id,root_id,owner_id,course_id,class_id,revision,state,doc) values(v_id,root,coalesce(old.owner_id,p_actor),(doc->>'courseId')::uuid,(doc->>'classId')::uuid,rev,doc->>'state',doc)
 on conflict(id) do update set course_id=excluded.course_id,class_id=excluded.class_id,revision=excluded.revision,state=excluded.state,doc=excluded.doc,updated_at=clock_timestamp();
 return doc;
exception when invalid_text_representation or numeric_value_out_of_range or foreign_key_violation then raise exception 'INVALID_INPUT';
end $$;
create table private.assessment_generation_results (
 job_id uuid primary key references public.ai_jobs(id), draft_id uuid not null references public.assessment_drafts(id), actor_id uuid not null references auth.users(id), created_at timestamptz not null default clock_timestamp()
);
alter table private.assessment_generation_results enable row level security;
revoke all on private.assessment_generation_results from public,anon,authenticated;
grant all on private.assessment_generation_results to service_role;
create function public.assessment_generated_result(p_actor uuid,p_job uuid) returns uuid language plpgsql stable security invoker set search_path='' as $$
declare j public.ai_jobs; result uuid; begin
 select * into j from public.ai_jobs where id=p_job and actor_id=p_actor and operation in ('generate_exam','generate_exercise','create_review');
 if not found or not public.academy_authorize_scope(p_actor,j.scope,'teach') then raise exception 'FORBIDDEN'; end if;
 select draft_id into result from private.assessment_generation_results where job_id=p_job and actor_id=p_actor;
 if result is not null and not private.assessment_teacher(p_actor,result) then raise exception 'FORBIDDEN'; end if;
 return result;
end $$;
revoke all on function public.assessment_generated_result(uuid,uuid) from public,anon,authenticated;
grant execute on function public.assessment_generated_result(uuid,uuid) to service_role;

create function public.assessment_save_generated(p_actor uuid,p_job uuid,p_base uuid,p_expected integer,p_doc jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.ai_jobs; base public.assessment_drafts; saved jsonb; doc jsonb:=p_doc; result uuid; payload jsonb; action text; config jsonb; editing boolean;
begin
 select * into j from public.ai_jobs where id=p_job and actor_id=p_actor and operation in ('generate_exam','generate_exercise','create_review') for update;
 if not found or not public.academy_authorize_scope(p_actor,j.scope,'teach') then raise exception 'FORBIDDEN'; end if;
 result:=public.assessment_generated_result(p_actor,p_job);
 if result is not null then return jsonb_build_object('draftId',result); end if;
 if j.status<>'running' or j.config_version<>(select version from private.ai_config_state where id) then raise exception 'CONFLICT'; end if;
 select document into config from public.ai_configurations where version=j.config_version;
 if not (config->>'enabled')::boolean then raise exception 'AI_DISABLED'; end if;
 if not coalesce((config->'permissions'->>j.operation)::boolean,false) then raise exception 'TOOL_DISABLED'; end if;
 select p.payload into payload from private.ai_job_payloads p where p.job_id=p_job;
 action:=payload->'request'->>'action';
 if p_base is distinct from (payload->'baseDraft'->>'id')::uuid or p_expected is distinct from (payload->'request'->>'expectedDraftRevision')::integer then raise exception 'INVALID_INPUT'; end if;
 if j.scope->>'courseId' is distinct from doc->>'courseId' or j.scope->>'classId' is distinct from doc->>'classId' or j.scope->'lessonIds' is distinct from doc->'lessonIds' then raise exception 'INVALID_INPUT'; end if;
 editing:=p_base is not null and action in ('regenerate_question','append_questions');
 if p_base is not null then
   select * into base from public.assessment_drafts where id=p_base for update;
   if not private.assessment_teacher(p_actor,p_base) then raise exception 'FORBIDDEN'; end if;
 end if;
 if editing and base.revision<>p_expected then doc:=doc||jsonb_build_object('id',gen_random_uuid(),'revision',0,'state','draft'); end if;
 saved:=public.assessment_save_draft(p_actor,doc);
 result:=(saved->>'id')::uuid;
 saved:=saved||jsonb_build_object('origin',jsonb_build_object('jobId',j.id,'action',action,'configVersion',j.config_version,'generatedAt',clock_timestamp()));
 update public.assessment_drafts set doc=saved,root_id=case when editing then base.root_id else root_id end where id=result;
 insert into private.assessment_generation_results(job_id,draft_id,actor_id) values(j.id,result,p_actor);
 return jsonb_build_object('draftId',result);
exception when invalid_text_representation or numeric_value_out_of_range or foreign_key_violation then raise exception 'INVALID_INPUT';
end $$;
revoke all on function public.assessment_save_generated(uuid,uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.assessment_save_generated(uuid,uuid,uuid,integer,jsonb) to service_role;
create function public.assessment_generation_payload(p_actor uuid,p_operation text,p_key text,p_request jsonb) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare j public.ai_jobs; payload jsonb; base uuid; begin
 if p_operation not in ('generate_exam','generate_exercise','create_review') then raise exception 'INVALID_INPUT'; end if;
 select * into j from public.ai_jobs where actor_id=p_actor and operation=p_operation and idempotency_key=p_key;
 if not found then return null; end if;
 if not public.academy_authorize_scope(p_actor,j.scope,'teach') then raise exception 'FORBIDDEN'; end if;
 select p.payload into payload from private.ai_job_payloads p where p.job_id=j.id;
 if payload->'request' is distinct from p_request then raise exception 'CONFLICT'; end if;
 base:=(payload->'baseDraft'->>'id')::uuid;
 if base is not null and not private.assessment_teacher(p_actor,base) then raise exception 'FORBIDDEN'; end if;
 return payload;
end $$;
revoke all on function public.assessment_generation_payload(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.assessment_generation_payload(uuid,text,text,jsonb) to service_role;
commit;
