begin;
create table public.ai_domain_events (
 id uuid primary key default gen_random_uuid(), type text not null check(type in ('lesson_published','live_lesson_ended','attempt_submitted')),
 actor_id uuid not null references auth.users(id), responsible_id uuid not null references auth.users(id), entity_id uuid not null, entity_version integer not null check(entity_version>0), scope jsonb not null,
 config_version bigint not null references public.ai_configurations(version), status text not null check(status in ('pending','dispatching','dispatched','skipped','needs_content','failed','cancelled')),
 reason text, error_code text, job_id uuid unique references public.ai_jobs(id), run_id text, attempt_count integer not null default 0 check(attempt_count between 0 and 3),
 execution_token uuid, lease_expires_at timestamptz, dispatch_token uuid, dispatch_expires_at timestamptz,
 created_at timestamptz not null default clock_timestamp(), finished_at timestamptz, unique(type,entity_id,entity_version)
);
create index ai_domain_events_scope on public.ai_domain_events(responsible_id,created_at desc,id);
create index ai_domain_events_recovery on public.ai_domain_events(status,lease_expires_at,dispatch_expires_at);
alter table public.ai_domain_events enable row level security;
revoke all on public.ai_domain_events from public,anon,authenticated;
grant select(id,type,actor_id,responsible_id,entity_id,entity_version,scope,config_version,status,reason,error_code,job_id,run_id,attempt_count,created_at,finished_at) on public.ai_domain_events to authenticated;
grant select,insert,update on public.ai_domain_events to service_role;
create policy responsible_domain_event on public.ai_domain_events for select to authenticated using(public.academy_authorize_scope((select auth.uid()),scope,'teach'));
create function private.ai_event_flag(p_type text) returns text language sql immutable set search_path='' as $$ select case p_type when 'lesson_published' then 'onLessonPublished' when 'live_lesson_ended' then 'onLiveEnded' when 'attempt_submitted' then 'onAttemptSubmitted' end $$;
create function private.ai_event_operation(p_type text) returns text language sql immutable set search_path='' as $$ select case p_type when 'lesson_published' then 'generate_exam' when 'live_lesson_ended' then 'generate_exercise' when 'attempt_submitted' then 'analyze_attempt' end $$;
create function private.ai_record_domain_event(p_type text,p_actor uuid,p_responsible uuid,p_entity uuid,p_version integer,p_scope jsonb,p_not_required text default null) returns void language plpgsql security definer set search_path='' as $$
declare d jsonb; state text:='pending'; reason text; code text; begin
 select c.document into d from public.ai_configurations c join private.ai_config_state s on s.version=c.version where s.id;
 if not coalesce((d->>'enabled')::boolean,false) then state:='skipped'; reason:='ai_disabled'; code:='AI_DISABLED';
 elsif d->'connection'->>'status'<>'ok' then state:='skipped'; reason:='connection_unavailable'; code:='PROVIDER_UNAVAILABLE';
 elsif not coalesce((d->'automations'->>private.ai_event_flag(p_type))::boolean,false) then state:='skipped'; reason:='automation_disabled'; code:='TOOL_DISABLED';
 elsif not coalesce((d->'permissions'->>private.ai_event_operation(p_type))::boolean,false) then state:='skipped'; reason:='tool_disabled'; code:='TOOL_DISABLED';
 elsif p_not_required is not null then state:='skipped'; reason:=p_not_required;
 end if;
 insert into public.ai_domain_events(type,actor_id,responsible_id,entity_id,entity_version,scope,config_version,status,reason,error_code,finished_at)
 values(p_type,p_actor,p_responsible,p_entity,p_version,jsonb_strip_nulls(p_scope),(d->>'version')::bigint,state,reason,code,case when state='skipped' then clock_timestamp() else null end)
 on conflict(type,entity_id,entity_version) do nothing;
end $$;
create function private.ai_capture_lesson_version() returns trigger language plpgsql security definer set search_path='' as $$
declare doc jsonb:=new.snapshot; event_type text; begin
 if doc->>'status'<>'published' then return new; end if;
 if doc->>'kind'='recorded' then event_type:='lesson_published';
 elsif doc->>'kind'='live' and doc->>'ended_at' is not null then event_type:='live_lesson_ended'; else return new; end if;
 perform private.ai_record_domain_event(event_type,new.created_by,coalesce((doc->>'teacher_user_id')::uuid,new.created_by),new.lesson_id,new.version,jsonb_build_object('courseId',doc->>'course_id','classId',doc->>'class_id','lessonIds',jsonb_build_array(new.lesson_id)));
 return new;
end $$;
create trigger ai_outbox_lesson_version after insert on public.academy_lesson_versions for each row execute function private.ai_capture_lesson_version();
create function private.ai_capture_attempt_submission() returns trigger language plpgsql security definer set search_path='' as $$
declare doc jsonb; responsible uuid; not_required text; begin
 if new.status<>'submitted' then return new; end if;
 if tg_op='UPDATE' and old.status='submitted' then return new; end if;
 select v.public_doc,h.created_by into doc,responsible from public.assessment_student_versions v join public.assessment_versions h on h.id=v.id where v.id=new.version_id;
 if not exists(select 1 from jsonb_array_elements(doc->'questions') q where q->>'kind'='essay') then not_required:='objective_only';
 elsif not exists(select 1 from jsonb_array_elements(doc->'questions') q where q->>'kind'='essay' and not private.assessment_blank(new.responses->>(q->>'id'))) then not_required:='blank_essays'; end if;
 perform private.ai_record_domain_event('attempt_submitted',new.student_user_id,responsible,new.id,(doc->>'version')::integer,jsonb_build_object('courseId',doc->>'courseId','classId',doc->>'classId','lessonIds',doc->'lessonIds'),not_required);
 return new;
end $$;
create trigger ai_outbox_attempt_submission after insert or update on public.assessment_attempts for each row execute function private.ai_capture_attempt_submission();
create function private.academy_live_end_clock() returns trigger language plpgsql set search_path='' as $$ begin
 if tg_op='UPDATE' and old.ended_at is not null and new.ended_at is distinct from old.ended_at then raise exception 'INVALID_INPUT'; end if;
 if new.kind='live' and new.ended_at is not null then
  if tg_op='INSERT' then new.ended_at:=clock_timestamp(); elsif old.ended_at is null then new.ended_at:=clock_timestamp(); end if;
 end if;
 return new;
end $$;
create trigger academy_live_end_clock before insert or update on public.academy_lessons for each row execute function private.academy_live_end_clock();
create function public.academy_transition_lesson(p_actor uuid,p_lesson uuid,p_expected integer,p_transition text) returns jsonb language plpgsql security definer set search_path='' as $$
declare l public.academy_lessons; previous jsonb; doc jsonb; begin
 perform private.academy_assert_actor(p_actor);
 select * into l from public.academy_lessons where id=p_lesson for update;
 if l.id is null then raise exception 'NOT_FOUND'; end if;
 if not private.academy_course_access(p_actor,l.course_id,l.class_id,true) then raise exception 'FORBIDDEN'; end if;
 if p_transition not in ('publish','end_live') or p_expected<1 then raise exception 'INVALID_INPUT'; end if;
 if l.version<>p_expected then
  select snapshot into previous from public.academy_lesson_versions where lesson_id=l.id and version=p_expected;
  if l.version=p_expected+1 and ((p_transition='publish' and l.status='published' and previous->>'status'<>'published') or (p_transition='end_live' and l.ended_at is not null and previous->>'ended_at' is null)) then return to_jsonb(l); end if;
  raise exception 'CONFLICT';
 end if;
 if p_transition='publish' then
  if l.status='published' then return to_jsonb(l); end if;
  doc:=to_jsonb(l)||jsonb_build_object('status','published');
 else
  if l.kind<>'live' or l.status<>'published' then raise exception 'INVALID_INPUT'; end if;
  if l.ended_at is not null then return to_jsonb(l); end if;
  doc:=to_jsonb(l)||jsonb_build_object('ended_at',clock_timestamp());
 end if;
 return public.academy_save_catalog(p_actor,'lesson',doc,p_expected);
end $$;
revoke all on function public.academy_transition_lesson(uuid,uuid,integer,text) from public,anon;
grant execute on function public.academy_transition_lesson(uuid,uuid,integer,text) to authenticated,service_role;
create function public.ai_claim_domain_event(p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare e public.ai_domain_events; begin
 select * into e from public.ai_domain_events where id=p_id for update;
 if e.id is null then raise exception 'NOT_FOUND'; end if;
 if e.status not in ('pending','dispatching') then return to_jsonb(e); end if;
 if e.status='dispatching' and e.lease_expires_at>clock_timestamp() then return null; end if;
 if e.attempt_count>=3 then update public.ai_domain_events set status='failed',error_code='WORKER_UNAVAILABLE',finished_at=clock_timestamp(),execution_token=null,lease_expires_at=null where id=e.id returning * into e; return to_jsonb(e); end if;
 update public.ai_domain_events set status='dispatching',attempt_count=attempt_count+1,execution_token=gen_random_uuid(),lease_expires_at=clock_timestamp()+interval '2 minutes',error_code=null where id=e.id returning * into e;
 return to_jsonb(e);
end $$;
create function public.ai_assert_automation_job(p_job uuid) returns boolean language plpgsql stable security invoker set search_path='' as $$
declare e public.ai_domain_events; d jsonb; begin
 select * into e from public.ai_domain_events where job_id=p_job;
 if e.id is null then return true; end if;
 select c.document into d from public.ai_configurations c join private.ai_config_state s on s.version=c.version where s.id;
 if not coalesce((d->>'enabled')::boolean,false) then raise exception 'AI_DISABLED'; end if;
 if e.status not in ('dispatching','dispatched') or not coalesce((d->'automations'->>private.ai_event_flag(e.type))::boolean,false) or not coalesce((d->'permissions'->>private.ai_event_operation(e.type))::boolean,false) then raise exception 'TOOL_DISABLED'; end if;
 if not public.academy_authorize_scope(e.responsible_id,e.scope,'teach') then raise exception 'FORBIDDEN'; end if;
 if e.type in ('lesson_published','live_lesson_ended') and not exists(select 1 from public.academy_lessons where id=e.entity_id and version=e.entity_version and status='published' and (e.type<>'live_lesson_ended' or ended_at is not null)) then raise exception 'CONTENT_NOT_READY'; end if;
 return true;
end $$;
create function private.ai_link_automation_job() returns trigger language plpgsql security definer set search_path='' as $$
declare e public.ai_domain_events; j public.ai_jobs; begin
 if new.payload->>'automationEventId' is null then return new; end if;
 select * into e from public.ai_domain_events where id=(new.payload->>'automationEventId')::uuid for update;
 select * into j from public.ai_jobs where id=new.job_id;
 if e.id is null or e.status<>'dispatching' or e.lease_expires_at<=clock_timestamp() or e.job_id is not null or j.actor_id<>e.responsible_id or j.operation<>private.ai_event_operation(e.type) or j.scope<>e.scope then raise exception 'FORBIDDEN'; end if;
 update public.ai_domain_events set job_id=j.id where id=e.id;
 perform public.ai_assert_automation_job(j.id);
 return new;
end $$;
create trigger ai_link_automation_job after insert on private.ai_job_payloads for each row execute function private.ai_link_automation_job();
create function public.ai_finish_domain_event(p_id uuid,p_token uuid,p_status text,p_error text default null,p_reason text default null) returns boolean language plpgsql security invoker set search_path='' as $$
declare e public.ai_domain_events; begin
 select * into e from public.ai_domain_events where id=p_id for update;
 if e.execution_token is distinct from p_token or e.status<>'dispatching' or e.lease_expires_at<=clock_timestamp() then raise exception 'CONFLICT'; end if;
 if p_status not in ('dispatched','needs_content','failed','cancelled','pending') or (p_status='dispatched' and e.job_id is null) then raise exception 'INVALID_INPUT'; end if;
 if p_status='dispatched' then perform public.ai_assert_automation_job(e.job_id); end if;
 update public.ai_domain_events set status=p_status,error_code=p_error,reason=p_reason,execution_token=null,lease_expires_at=null,finished_at=case when p_status in ('needs_content','failed','cancelled') then clock_timestamp() else null end where id=e.id;
 return true;
end $$;
create function public.ai_claim_event_dispatch(p_id uuid) returns uuid language plpgsql security invoker set search_path='' as $$
declare token uuid; begin
 update public.ai_domain_events set dispatch_token=gen_random_uuid(),dispatch_expires_at=clock_timestamp()+interval '30 seconds' where id=p_id and status in ('pending','dispatching') and (dispatch_expires_at is null or dispatch_expires_at<=clock_timestamp()) and run_id is null returning dispatch_token into token;
 return token;
end $$;
create function public.ai_record_event_dispatch(p_id uuid,p_token uuid,p_run text default null) returns boolean language plpgsql security invoker set search_path='' as $$ begin
 update public.ai_domain_events set run_id=p_run,dispatch_token=null,dispatch_expires_at=case when p_run is null then clock_timestamp()+interval '5 seconds' else null end where id=p_id and dispatch_token=p_token;
 return found;
end $$;
create function private.ai_guard_automation_result() returns trigger language plpgsql security definer set search_path='' as $$
declare job uuid; begin
 if tg_table_name='assessment_grade_items' then select job_id into job from public.assessment_grade_analyses where id=new.analysis_id; else job:=new.job_id; end if;
 perform public.ai_assert_automation_job(job); return new;
end $$;
create trigger ai_guard_generated_automation before insert on private.assessment_generation_results for each row execute function private.ai_guard_automation_result();
create trigger ai_guard_analysis_automation before insert or update on public.assessment_grade_analyses for each row execute function private.ai_guard_automation_result();
create trigger ai_guard_grade_item_automation before insert or update on public.assessment_grade_items for each row execute function private.ai_guard_automation_result();
revoke all on function private.ai_event_flag(text),private.ai_event_operation(text),private.ai_record_domain_event(text,uuid,uuid,uuid,integer,jsonb,text),private.ai_capture_lesson_version(),private.ai_capture_attempt_submission(),private.ai_link_automation_job(),private.ai_guard_automation_result(),private.academy_live_end_clock() from public,anon,authenticated;
grant execute on function private.ai_event_flag(text),private.ai_event_operation(text) to service_role;
revoke all on function public.ai_claim_domain_event(uuid),public.ai_assert_automation_job(uuid),public.ai_finish_domain_event(uuid,uuid,text,text,text),public.ai_claim_event_dispatch(uuid),public.ai_record_event_dispatch(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.ai_claim_domain_event(uuid),public.ai_assert_automation_job(uuid),public.ai_finish_domain_event(uuid,uuid,text,text,text),public.ai_claim_event_dispatch(uuid),public.ai_record_event_dispatch(uuid,uuid,text) to service_role;
commit;
