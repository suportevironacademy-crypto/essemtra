begin;
create table public.assessment_attempts (
 id uuid primary key default gen_random_uuid(), version_id uuid not null references public.assessment_versions(id), student_user_id uuid not null references auth.users(id), seq integer not null check(seq>0),
 responses jsonb not null default '{}', revision integer not null default 1 check(revision>0), status text not null default 'active' check(status in ('active','submitted')),
 started_at timestamptz not null, deadline_at timestamptz not null, finished_at timestamptz, answered integer not null default 0 check(answered>=0), unanswered integer not null check(unanswered>=0),
 check(deadline_at>started_at), check((status='active' and finished_at is null) or (status='submitted' and finished_at is not null and finished_at<=deadline_at)), unique(student_user_id,version_id,seq)
);
create unique index assessment_one_active_attempt on public.assessment_attempts(student_user_id,version_id) where status='active';
create index assessment_expiring_attempts on public.assessment_attempts(deadline_at,id) where status='active';
create index assessment_attempts_version on public.assessment_attempts(version_id,id);
create table private.assessment_deadline_dispatches (
 attempt_id uuid primary key references public.assessment_attempts(id), run_id text, dispatch_token uuid, lease_expires_at timestamptz, error_code text, dispatched_at timestamptz
);
alter table private.assessment_deadline_dispatches enable row level security;
revoke all on private.assessment_deadline_dispatches from public,anon,authenticated;
grant all on private.assessment_deadline_dispatches to service_role;
alter table public.assessment_attempts enable row level security;
revoke all on public.assessment_attempts from public,anon,authenticated;
grant select on public.assessment_attempts to authenticated;
grant all on public.assessment_attempts to service_role;

create or replace function private.assessment_version_access(p_actor uuid,p_version uuid) returns boolean language plpgsql stable security definer set search_path='' as $$
declare v public.assessment_student_versions; a jsonb; lid uuid; l public.academy_lessons;
begin
 if p_actor is distinct from auth.uid() and current_setting('role',true)<>'service_role' then return false; end if;
 select * into v from public.assessment_student_versions where id=p_version and draft_id is not null;
 if not found then return false; end if;
 if private.assessment_teacher(p_actor,v.draft_id) then return true; end if;
 if not v.active or not exists(select 1 from public.assessment_recipients where version_id=v.id and student_user_id=p_actor) then return false; end if;
 if not public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',v.course_id,'classId',v.class_id,'lessonIds',v.public_doc->'lessonIds'),'read') then return false; end if;
 a:=v.public_doc->'audience';
 if clock_timestamp()<(a->>'availableAt')::timestamptz then return false; end if;
 -- A prerequisite already met for this immutable activity stays met. Revoked
 -- enrollment and unpublished lessons above still deny every subsequent read.
 if exists(select 1 from public.assessment_attempts where version_id=v.id and student_user_id=p_actor) then return true; end if;
 for lid in select value::uuid from jsonb_array_elements_text(v.public_doc->'lessonIds') loop
   select * into l from public.academy_lessons where id=lid;
   if a->>'releaseRule'='lesson_completed' and not exists(select 1 from public.academy_lesson_progress where user_id=p_actor and lesson_id=lid and version=l.version and completed_at is not null) then return false; end if;
   if a->>'releaseRule'='live_ended' and (l.kind<>'live' or l.ended_at is null or l.ended_at>clock_timestamp()) then return false; end if;
 end loop;
 return true;
end $$;
create function private.assessment_attempt_access(p_actor uuid,p_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select (p_actor=auth.uid() or current_setting('role',true)='service_role') and exists(select 1 from public.assessment_attempts a join public.assessment_student_versions v on v.id=a.version_id
 where a.id=p_id and ((a.student_user_id=p_actor and private.assessment_version_access(p_actor,v.id)) or private.assessment_teacher(p_actor,v.draft_id)))
$$;
revoke all on function private.assessment_attempt_access(uuid,uuid) from public,anon;
grant execute on function private.assessment_attempt_access(uuid,uuid) to authenticated,service_role;
create policy assessment_attempt_scoped_read on public.assessment_attempts for select to authenticated using(private.assessment_attempt_access((select auth.uid()),id));
create function private.assessment_attempt_view(a public.assessment_attempts,p_actor uuid) returns jsonb language sql volatile security invoker set search_path='' as $$
 select jsonb_build_object('id',a.id,'versionId',a.version_id,'seq',a.seq,'responses',a.responses,'revision',a.revision,'startedAt',a.started_at,'deadlineAt',a.deadline_at,'finishedAt',a.finished_at,'status',a.status,'answered',a.answered,'unanswered',a.unanswered,'serverNow',clock_timestamp(),'releasedResult',null)
$$;
revoke all on function private.assessment_attempt_view(public.assessment_attempts,uuid) from public,anon,authenticated;
grant execute on function private.assessment_attempt_view(public.assessment_attempts,uuid) to service_role;

create function private.assessment_finalize(p_id uuid,p_force boolean) returns public.assessment_attempts language plpgsql security invoker set search_path='' as $$
declare a public.assessment_attempts; questions jsonb; responded integer;
begin
 select * into a from public.assessment_attempts where id=p_id for update;
 if a.id is null then raise exception 'NOT_FOUND'; end if;
 if a.status='submitted' or (not p_force and a.deadline_at>clock_timestamp()) then return a; end if;
 select public_doc->'questions' into questions from public.assessment_student_versions where id=a.version_id;
 select count(*) into responded from jsonb_array_elements(questions) q where length(btrim(coalesce(a.responses->>(q->>'id'),''),E' \n\r\t'))>0;
 update public.assessment_attempts set status='submitted',finished_at=least(clock_timestamp(),deadline_at),revision=revision+1,answered=responded,unanswered=jsonb_array_length(questions)-responded where id=p_id returning * into a;
 return a;
end $$;
revoke all on function private.assessment_finalize(uuid,boolean) from public,anon,authenticated;
grant execute on function private.assessment_finalize(uuid,boolean) to service_role;

create function public.assessment_start_attempt(p_actor uuid,p_version uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v public.assessment_student_versions; a public.assessment_attempts; n integer; started timestamptz; deadline timestamptz;
begin
 perform pg_advisory_xact_lock(hashtextextended('assessment-attempt:'||p_actor::text||':'||p_version::text,0));
 select * into v from public.assessment_student_versions where id=p_version and draft_id is not null;
 if not found or not private.assessment_version_access(p_actor,p_version) or not exists(select 1 from public.assessment_recipients where version_id=p_version and student_user_id=p_actor) then raise exception 'FORBIDDEN'; end if;
 select * into a from public.assessment_attempts where version_id=p_version and student_user_id=p_actor and status='active' for update;
 if a.id is not null then
   a:=private.assessment_finalize(a.id,false);
   if not private.assessment_version_access(p_actor,p_version) then raise exception 'FORBIDDEN'; end if;
   if a.status='active' then return jsonb_build_object('attempt',private.assessment_attempt_view(a,p_actor),'errorCode',null); end if;
 end if;
 started:=clock_timestamp();
 if started<(v.public_doc->'audience'->>'availableAt')::timestamptz or started>=coalesce((v.public_doc->'audience'->>'dueAt')::timestamptz,'infinity'::timestamptz) then return jsonb_build_object('errorCode','ATTEMPT_EXPIRED'); end if;
 select coalesce(max(seq),0)+1 into n from public.assessment_attempts where version_id=p_version and student_user_id=p_actor;
 if n>(v.public_doc->'rules'->>'attempts')::integer then return jsonb_build_object('errorCode','LIMIT_REACHED'); end if;
 deadline:=least(started+make_interval(mins=>(v.public_doc->'rules'->>'durationMinutes')::integer),coalesce((v.public_doc->'audience'->>'dueAt')::timestamptz,'infinity'::timestamptz));
 insert into public.assessment_attempts(version_id,student_user_id,seq,started_at,deadline_at,unanswered) values(p_version,p_actor,n,started,deadline,jsonb_array_length(v.public_doc->'questions')) returning * into a;
 insert into private.assessment_deadline_dispatches(attempt_id) values(a.id);
 return jsonb_build_object('attempt',private.assessment_attempt_view(a,p_actor),'errorCode',null);
end $$;
revoke all on function public.assessment_start_attempt(uuid,uuid) from public,anon,authenticated;
grant execute on function public.assessment_start_attempt(uuid,uuid) to service_role;

create function public.assessment_save_answers(p_actor uuid,p_id uuid,p_expected integer,p_edits jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.assessment_attempts; questions jsonb; edit record; q jsonb; responded integer;
begin
 if not private.assessment_attempt_access(p_actor,p_id) then raise exception 'FORBIDDEN'; end if;
 select * into a from public.assessment_attempts where id=p_id for update;
 if a.student_user_id<>p_actor or not private.assessment_attempt_access(p_actor,p_id) then raise exception 'FORBIDDEN'; end if;
 a:=private.assessment_finalize(a.id,false);
 if a.deadline_at<=clock_timestamp() then return jsonb_build_object('attempt',private.assessment_attempt_view(a,p_actor),'expired',true); end if;
 if a.status<>'active' or a.revision<>p_expected then raise exception 'CONFLICT'; end if;
 if jsonb_typeof(p_edits)<>'object' or (select count(*) from jsonb_each(p_edits)) not between 1 and 60 then raise exception 'INVALID_INPUT'; end if;
 select public_doc->'questions' into questions from public.assessment_student_versions where id=a.version_id;
 for edit in select * from jsonb_each(p_edits) loop
   select value into q from jsonb_array_elements(questions) where value->>'id'=edit.key;
   if not found or jsonb_typeof(edit.value)<>'string' or length(edit.value#>>'{}')>20000 then raise exception 'INVALID_INPUT'; end if;
   if q->>'kind' in ('multiple_choice','true_false') and edit.value#>>'{}'<>'' and not q->'options' ? (edit.value#>>'{}') then raise exception 'INVALID_INPUT'; end if;
 end loop;
 a.responses:=a.responses||p_edits;
 select count(*) into responded from jsonb_array_elements(questions) x where length(btrim(coalesce(a.responses->>(x->>'id'),''),E' \n\r\t'))>0;
 update public.assessment_attempts set responses=a.responses,revision=revision+1,answered=responded,unanswered=jsonb_array_length(questions)-responded where id=p_id returning * into a;
 return jsonb_build_object('attempt',private.assessment_attempt_view(a,p_actor),'expired',false);
end $$;
revoke all on function public.assessment_save_answers(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.assessment_save_answers(uuid,uuid,integer,jsonb) to service_role;
create function public.assessment_finish_attempt(p_actor uuid,p_id uuid,p_expected integer) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.assessment_attempts; begin
 if not private.assessment_attempt_access(p_actor,p_id) then raise exception 'FORBIDDEN'; end if;
 select * into a from public.assessment_attempts where id=p_id for update;
 if a.student_user_id<>p_actor or not private.assessment_attempt_access(p_actor,p_id) then raise exception 'FORBIDDEN'; end if;
 if a.status='active' and a.deadline_at>clock_timestamp() and a.revision<>p_expected then raise exception 'CONFLICT'; end if;
 a:=private.assessment_finalize(p_id,true);
 return private.assessment_attempt_view(a,p_actor);
end $$;
revoke all on function public.assessment_finish_attempt(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.assessment_finish_attempt(uuid,uuid,integer) to service_role;
create function public.assessment_get_attempt(p_actor uuid,p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.assessment_attempts; begin
 if not private.assessment_attempt_access(p_actor,p_id) then raise exception 'FORBIDDEN'; end if;
 a:=private.assessment_finalize(p_id,false);
 if not private.assessment_attempt_access(p_actor,p_id) then raise exception 'FORBIDDEN'; end if;
 return private.assessment_attempt_view(a,p_actor);
end $$;
revoke all on function public.assessment_get_attempt(uuid,uuid) from public,anon,authenticated;
grant execute on function public.assessment_get_attempt(uuid,uuid) to service_role;
create function public.assessment_close_expired(p_id uuid) returns void language plpgsql security invoker set search_path='' as $$ begin perform private.assessment_finalize(p_id,false); end $$;
revoke all on function public.assessment_close_expired(uuid) from public,anon,authenticated;
grant execute on function public.assessment_close_expired(uuid) to service_role;
create function public.assessment_close_expired_batch(p_limit integer default 100) returns integer language plpgsql security invoker set search_path='' as $$
declare v_id uuid; n integer:=0; begin
 if p_limit not between 1 and 500 then raise exception 'INVALID_INPUT'; end if;
 for v_id in select id from public.assessment_attempts where status='active' and deadline_at<=clock_timestamp() order by deadline_at,id limit p_limit for update skip locked loop
   perform private.assessment_finalize(v_id,false); n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function public.assessment_close_expired_batch(integer) from public,anon,authenticated;
grant execute on function public.assessment_close_expired_batch(integer) to service_role;

create function public.assessment_claim_deadline(p_actor uuid,p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare d private.assessment_deadline_dispatches; token uuid; begin
 if not private.assessment_attempt_access(p_actor,p_id) then raise exception 'FORBIDDEN'; end if;
 if not exists(select 1 from public.assessment_attempts where id=p_id and status='active') then return '{}'::jsonb; end if;
 select * into d from private.assessment_deadline_dispatches where attempt_id=p_id for update;
 if d.run_id is not null or d.lease_expires_at>clock_timestamp() then return '{}'::jsonb; end if;
 token:=gen_random_uuid(); update private.assessment_deadline_dispatches set dispatch_token=token,lease_expires_at=clock_timestamp()+interval '30 seconds' where attempt_id=p_id;
 return jsonb_build_object('token',token);
end $$;
revoke all on function public.assessment_claim_deadline(uuid,uuid) from public,anon,authenticated;
grant execute on function public.assessment_claim_deadline(uuid,uuid) to service_role;
create function public.assessment_record_deadline(p_id uuid,p_token uuid,p_run text) returns void language plpgsql security invoker set search_path='' as $$ begin
 if length(p_run)>300 then raise exception 'INVALID_INPUT'; end if;
 update private.assessment_deadline_dispatches set run_id=p_run,dispatch_token=null,lease_expires_at=null,error_code=case when p_run is null then 'WORKER_UNAVAILABLE' else null end,dispatched_at=case when p_run is not null then clock_timestamp() else null end where attempt_id=p_id and dispatch_token=p_token;
end $$;
revoke all on function public.assessment_record_deadline(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.assessment_record_deadline(uuid,uuid,text) to service_role;
create function public.assessment_deadline_state(p_id uuid) returns jsonb language sql volatile security invoker set search_path='' as $$
 select jsonb_build_object('done',status='submitted','waitMs',greatest(0,ceil(extract(epoch from deadline_at-clock_timestamp())*1000))) from public.assessment_attempts where id=p_id
$$;
revoke all on function public.assessment_deadline_state(uuid) from public,anon,authenticated;
grant execute on function public.assessment_deadline_state(uuid) to service_role;
-- A SQL-only sweep covers a crash after inserting an attempt but before the
-- Workflow dispatch. Logical finish time always stays at or before deadline.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('vyron-assessment-deadlines','* * * * *','select public.assessment_close_expired_batch(100)');
-- Legacy adapters accept an opaque attempt ID, never a browser sequence/time.
create function public.academy_write_legacy_attempt(p_actor uuid,p_assessment text,p_attempt uuid,p_responses jsonb,p_finish boolean) returns jsonb language plpgsql security invoker set search_path='' as $$
declare sequence integer; begin
 perform pg_advisory_xact_lock(hashtextextended('legacy-attempt:'||p_actor::text||':'||p_assessment,0));
 if p_attempt is not null then
   select seq into sequence from public.attempts where id=p_attempt and assessment_id=p_assessment and student_key=p_actor::text;
   if not found then raise exception 'FORBIDDEN'; end if;
 else
   if p_finish then raise exception 'INVALID_INPUT'; end if;
   select seq into sequence from public.attempts where assessment_id=p_assessment and student_key=p_actor::text and finished_at is null order by seq desc limit 1;
   if not found then select coalesce(max(seq)+1,0) into sequence from public.attempts where assessment_id=p_assessment and student_key=p_actor::text; end if;
 end if;
 return public.academy_save_legacy_attempt(p_actor,p_assessment,sequence,p_responses,p_finish);
end $$;
revoke all on function public.academy_write_legacy_attempt(uuid,text,uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.academy_write_legacy_attempt(uuid,text,uuid,jsonb,boolean) to service_role;
revoke execute on function public.academy_save_legacy_attempt(uuid,text,integer,jsonb,boolean) from authenticated;
commit;
