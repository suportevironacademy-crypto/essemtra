begin;
create table public.assessment_student_versions (
 id uuid primary key default gen_random_uuid(), assessment_id text not null references public.assessments(id), version integer not null check(version>0),
 course_id uuid not null references public.academy_courses(id), class_id uuid, public_doc jsonb not null, active boolean not null default true,
 created_at timestamptz not null default now(), unique(assessment_id,version), foreign key(class_id,course_id) references public.academy_classes(id,course_id)
);
create table public.assessment_recipients (
 version_id uuid not null references public.assessment_student_versions(id), student_user_id uuid not null references auth.users(id), primary key(version_id,student_user_id)
);
create index assessment_recipients_student on public.assessment_recipients(student_user_id,version_id);
create or replace function private.protect_published_assessment() returns trigger language plpgsql set search_path='' as $$ begin
 if (old.doc->>'published'='true' or exists(select 1 from public.assessment_student_versions where assessment_id=old.id) or exists(select 1 from public.attempts where assessment_id=old.id))
 and (new.doc-'published') is distinct from (old.doc-'published') then raise exception 'CONFLICT'; end if;
 if new.owner_id is distinct from old.owner_id then raise exception 'FORBIDDEN'; end if;
 return new;
end $$;
revoke all on function private.protect_published_assessment() from public,anon,authenticated;
alter table public.assessment_student_versions enable row level security;
alter table public.assessment_recipients enable row level security;
revoke all on public.assessment_student_versions,public.assessment_recipients from public,anon,authenticated;
grant select on public.assessment_student_versions,public.assessment_recipients to authenticated;
grant all on public.assessment_student_versions,public.assessment_recipients to service_role;

create function private.legacy_teacher(p_actor uuid,p_assessment text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare a public.assessments;
begin
 if p_actor is distinct from auth.uid() and current_setting('role',true)<>'service_role' then return false; end if;
 if exists(select 1 from public.user_roles where user_id=p_actor and role='admin') then return true; end if;
 select * into a from public.assessments where id=p_assessment;
 if not found or a.owner_id<>p_actor or not exists(select 1 from public.user_roles where user_id=p_actor and role='professor') then return false; end if;
 if a.doc->>'courseId' is null then return true; end if;
 return private.academy_course_access(p_actor,(a.doc->>'courseId')::uuid,(a.doc->>'classId')::uuid,true);
exception when invalid_text_representation then return false;
end $$;
revoke all on function private.legacy_teacher(uuid,text) from public,anon;
grant execute on function private.legacy_teacher(uuid,text) to authenticated,service_role;

create function private.legacy_version_access(p_actor uuid,p_version uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select (p_actor=auth.uid() or current_setting('role',true)='service_role') and exists(
 select 1 from public.assessment_student_versions v join public.assessments a on a.id=v.assessment_id
 where v.id=p_version and (private.legacy_teacher(p_actor,a.id) or (v.active and a.doc->>'published'='true'
 and exists(select 1 from public.assessment_recipients r where r.version_id=v.id and r.student_user_id=p_actor)
 and private.academy_course_access(p_actor,v.course_id,v.class_id,false))))
$$;
revoke all on function private.legacy_version_access(uuid,uuid) from public,anon;
grant execute on function private.legacy_version_access(uuid,uuid) to authenticated,service_role;
create policy assessment_public_read on public.assessment_student_versions for select to authenticated using(private.legacy_version_access(auth.uid(),id));
create policy assessment_recipient_read on public.assessment_recipients for select to authenticated using(private.legacy_version_access(auth.uid(),version_id) and (student_user_id=auth.uid() or exists(select 1 from public.assessment_student_versions v where v.id=version_id and private.legacy_teacher(auth.uid(),v.assessment_id))));
drop policy assessments_read on public.assessments;
create policy assessments_read on public.assessments for select to authenticated using(private.legacy_teacher(auth.uid(),id));
revoke insert,update,delete on public.assessments from authenticated;

drop policy students_private on public.students;
create policy students_private on public.students for select to authenticated using(owner_id=auth.uid() or public.has_role(auth.uid(),'admin') or (public.has_role(auth.uid(),'professor') and (
 exists(select 1 from public.academy_course_enrollments e where e.student_user_id=students.owner_id and e.status='active' and private.academy_course_access(auth.uid(),e.course_id,e.class_id,true))
 or exists(select 1 from public.academy_enrollments e where e.student_id=students.owner_id and e.teacher_id=auth.uid() and e.status='active'))));

create function public.academy_save_legacy(p_actor uuid,p_doc jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_id text; v_course uuid; v_class uuid; v_version uuid; v_old public.assessments; v_public jsonb; v_questions jsonb; v_recipients text[]; v_published boolean;
begin
 perform private.academy_assert_actor(p_actor);
 if not exists(select 1 from public.user_roles where user_id=p_actor and role in ('professor','admin')) then raise exception 'FORBIDDEN'; end if;
 v_id:=p_doc->>'id'; v_published:=coalesce((p_doc->>'published')::boolean,false);
 if length(v_id) not between 1 and 100 or jsonb_typeof(p_doc->'questions')<>'array' or jsonb_array_length(p_doc->'questions')>60 then raise exception 'INVALID_INPUT'; end if;
 perform pg_advisory_xact_lock(hashtextextended('legacy-assessment:'||v_id,0));
 select * into v_old from public.assessments where id=v_id for update;
 if found and not private.legacy_teacher(p_actor,v_id) then raise exception 'FORBIDDEN'; end if;
 if v_old.id is not null and (v_old.doc->>'published'='true' or exists(select 1 from public.assessment_student_versions where assessment_id=v_id)) and (v_old.doc-'published')<>(p_doc-'published') then raise exception 'CONFLICT'; end if;
 v_course:=(p_doc->>'courseId')::uuid; v_class:=(p_doc->>'classId')::uuid;
 if v_course is not null and not private.academy_course_access(p_actor,v_course,v_class,true) then raise exception 'FORBIDDEN'; end if;
 if v_published then
   if v_course is null or jsonb_array_length(p_doc->'questions')=0 or p_doc->'publication' is null then raise exception 'INVALID_INPUT'; end if;
   if p_doc->'publication'->>'audience'='students' then
     select array_agg(value) into v_recipients from jsonb_array_elements_text(p_doc->'publication'->'studentIds');
     if coalesce(cardinality(v_recipients),0)=0 or exists(select 1 from unnest(v_recipients) t where t !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$') then raise exception 'INVALID_INPUT'; end if;
     if exists(select 1 from unnest(v_recipients) t where not exists(select 1 from public.academy_course_enrollments e where e.student_user_id=t::uuid and e.course_id=v_course and e.status='active' and (v_class is null or e.class_id=v_class))) then raise exception 'INVALID_INPUT'; end if;
   elsif p_doc->'publication'->>'audience'='class' then
     if v_class is null or not exists(select 1 from public.academy_classes where id=v_class and course_id=v_course) then raise exception 'INVALID_INPUT'; end if;
   else raise exception 'INVALID_INPUT'; end if;
   if (p_doc->'publication'->>'duration')::integer not between 1 and 240 or (p_doc->'publication'->>'attempts')::integer not between 1 and 100
   or (p_doc->'publication'->>'dueAt')::timestamptz <= (p_doc->'publication'->>'availableAt')::timestamptz then raise exception 'INVALID_INPUT'; end if;
 end if;
 insert into public.assessments(id,doc,owner_id) values(v_id,p_doc,coalesce(v_old.owner_id,p_actor)) on conflict(id) do update set doc=excluded.doc;
 if not v_published then
   update public.assessment_student_versions set active=false where assessment_id=v_id;
   return jsonb_build_object('id',v_id,'versionId',null);
 end if;
 select id into v_version from public.assessment_student_versions where assessment_id=v_id and active order by version desc limit 1;
 if v_version is not null then return jsonb_build_object('id',v_id,'versionId',v_version); end if;
 v_version:=gen_random_uuid();
 select jsonb_agg(jsonb_build_object('id',coalesce(nullif(q->>'id',''),v_id||':q:'||n),'q',q->>'q','options',q->'options','points',coalesce((q->>'points')::numeric,1),
 'kind',case when jsonb_array_length(q->'options')=0 then 'essay' when q->'options' @> '["Verdadeiro","Falso"]'::jsonb and jsonb_array_length(q->'options')=2 then 'true_false' else 'multiple_choice' end) order by n)
 into v_questions from jsonb_array_elements(p_doc->'questions') with ordinality as t(q,n);
 v_public:=jsonb_build_object('id',v_id,'versionId',v_version,'courseId',v_course,'classId',v_class,'lessonIds',coalesce(p_doc->'lessonIds','[]'::jsonb),
 'lang',coalesce(p_doc->>'lang',''),'level',coalesce(p_doc->>'level',''),'theme',coalesce(p_doc->>'theme',''),'title',coalesce(p_doc->>'title',''),'instructions',coalesce(p_doc->>'instructions',''),
 'kind',coalesce(p_doc->>'kind','Avaliação'),'type',coalesce(p_doc->>'type',''),'professor',coalesce((select display_name from public.profiles where id=coalesce(v_old.owner_id,p_actor)),''),
 'published',true,'createdAt',coalesce((p_doc->>'createdAt')::numeric,0),'questions',v_questions,
 'publication',jsonb_build_object('availableAt',p_doc->'publication'->>'availableAt','dueAt',p_doc->'publication'->>'dueAt','duration',(p_doc->'publication'->>'duration')::integer,'attempts',(p_doc->'publication'->>'attempts')::integer,'showGrade',coalesce((p_doc->'publication'->>'showGrade')::boolean,false)));
 insert into public.assessment_student_versions(id,assessment_id,version,course_id,class_id,public_doc) values(v_version,v_id,coalesce((select max(version)+1 from public.assessment_student_versions where assessment_id=v_id),1),v_course,v_class,v_public);
 insert into public.assessment_recipients(version_id,student_user_id) select distinct v_version,e.student_user_id from public.academy_course_enrollments e where e.course_id=v_course and e.status='active' and (v_class is null or e.class_id=v_class) and (v_recipients is null or e.student_user_id::text=any(v_recipients));
 insert into public.academy_audit_events(actor_id,operation,entity_id) values(p_actor,'publish_legacy_assessment',v_version);
 return jsonb_build_object('id',v_id,'versionId',v_version);
exception when invalid_text_representation or datetime_field_overflow or check_violation then raise exception 'INVALID_INPUT';
end $$;
revoke all on function public.academy_save_legacy(uuid,jsonb) from public,anon;
grant execute on function public.academy_save_legacy(uuid,jsonb) to authenticated,service_role;

create function public.academy_student_assessments(p_actor uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$ declare result jsonb; begin
 perform private.academy_assert_actor(p_actor);
 select coalesce(jsonb_agg(v.public_doc order by v.created_at desc),'[]'::jsonb) into result from public.assessment_student_versions v
 where v.active and private.legacy_version_access(p_actor,v.id) and exists(select 1 from public.assessment_recipients r where r.version_id=v.id and r.student_user_id=p_actor);
 return result;
end $$;
revoke all on function public.academy_student_assessments(uuid) from public,anon;
grant execute on function public.academy_student_assessments(uuid) to authenticated,service_role;

alter table public.attempts add column released_at timestamptz, add column reviewer_id uuid references auth.users(id);
update public.attempts t set released_at=t.finished_at where t.finished_at is not null and not t.pending and exists(select 1 from public.assessments a where a.id=t.assessment_id and coalesce((a.doc->'publication'->>'showGrade')::boolean,true));
create function private.legacy_grade_visible(p_assessment text,p_released timestamptz) returns boolean
language sql stable security definer set search_path='' as $$ select p_released is not null and exists(select 1 from public.assessments a where a.id=p_assessment and coalesce((a.doc->'publication'->>'showGrade')::boolean,true)) $$;
revoke all on function private.legacy_grade_visible(text,timestamptz) from public,anon;
grant execute on function private.legacy_grade_visible(text,timestamptz) to authenticated,service_role;
drop policy attempts_read on public.attempts;
create policy attempts_read on public.attempts for select to authenticated using(private.legacy_teacher(auth.uid(),assessment_id) or (student_key=auth.uid()::text and private.legacy_grade_visible(assessment_id,released_at)));

create function private.legacy_attempt_view(p_actor uuid,p_attempt public.attempts) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',p_attempt.id,'key',p_attempt.student_key,'assessmentId',p_attempt.assessment_id,'seq',p_attempt.seq,'responses',p_attempt.responses,
 'startedAt',extract(epoch from p_attempt.started_at)*1000,'finishedAt',extract(epoch from p_attempt.finished_at)*1000,
 'score',case when private.legacy_teacher(p_actor,p_attempt.assessment_id) or private.legacy_grade_visible(p_attempt.assessment_id,p_attempt.released_at) then p_attempt.score end,
 'earned',case when private.legacy_teacher(p_actor,p_attempt.assessment_id) or private.legacy_grade_visible(p_attempt.assessment_id,p_attempt.released_at) then p_attempt.earned end,
 'pending',case when private.legacy_teacher(p_actor,p_attempt.assessment_id) then p_attempt.pending else not private.legacy_grade_visible(p_attempt.assessment_id,p_attempt.released_at) end,
 'feedback',case when private.legacy_teacher(p_actor,p_attempt.assessment_id) or private.legacy_grade_visible(p_attempt.assessment_id,p_attempt.released_at) then p_attempt.feedback end)
$$;
revoke all on function private.legacy_attempt_view(uuid,public.attempts) from public,anon,authenticated;

create function public.academy_legacy_attempts(p_actor uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$ declare result jsonb; begin
 perform private.academy_assert_actor(p_actor);
 select coalesce(jsonb_agg(private.legacy_attempt_view(p_actor,t) order by t.started_at),'[]'::jsonb) into result from public.attempts t
 where t.student_key=p_actor::text or private.legacy_teacher(p_actor,t.assessment_id);
 return result;
end $$;
revoke all on function public.academy_legacy_attempts(uuid) from public,anon;
grant execute on function public.academy_legacy_attempts(uuid) to authenticated,service_role;

create function public.academy_save_legacy_attempt(p_actor uuid,p_assessment text,p_seq integer,p_responses jsonb,p_finish boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.assessments; v public.assessment_student_versions; t public.attempts; deadline timestamptz; earned numeric; maximum numeric; v_attempt_count integer;
begin
 perform private.academy_assert_actor(p_actor);
 perform pg_advisory_xact_lock(hashtextextended('legacy-attempt:'||p_actor::text||':'||p_assessment,0));
 select * into v from public.assessment_student_versions s where s.assessment_id=p_assessment and s.active and private.legacy_version_access(p_actor,s.id) and exists(select 1 from public.assessment_recipients r where r.version_id=s.id and r.student_user_id=p_actor) order by s.version desc limit 1;
 if not found then raise exception 'FORBIDDEN'; end if;
 select * into a from public.assessments where id=p_assessment;
 select * into t from public.attempts where assessment_id=p_assessment and student_key=p_actor::text and seq=p_seq for update;
 if t.id is not null and t.finished_at is not null then
   if p_finish then return private.legacy_attempt_view(p_actor,t); end if;
   raise exception 'CONFLICT';
 end if;
 if t.id is null then
   if now()<(v.public_doc->'publication'->>'availableAt')::timestamptz or now()>=(v.public_doc->'publication'->>'dueAt')::timestamptz then raise exception 'ATTEMPT_EXPIRED'; end if;
   select count(*) into v_attempt_count from public.attempts where assessment_id=p_assessment and student_key=p_actor::text;
   if v_attempt_count>=(v.public_doc->'publication'->>'attempts')::integer then raise exception 'LIMIT_REACHED'; end if;
   if p_seq<>coalesce((select max(seq)+1 from public.attempts where assessment_id=p_assessment and student_key=p_actor::text),0) then raise exception 'CONFLICT'; end if;
   insert into public.attempts(assessment_id,student_key,seq,responses,started_at,pending) values(p_assessment,p_actor::text,p_seq,'{}',now(),true) returning * into t;
 end if;
 deadline:=least(t.started_at+make_interval(mins=>(v.public_doc->'publication'->>'duration')::integer),(v.public_doc->'publication'->>'dueAt')::timestamptz);
 if jsonb_typeof(p_responses)<>'object' or (select count(*) from jsonb_each(p_responses))>60 or exists(select 1 from jsonb_each(p_responses) r where r.key !~ '^[0-9]{1,2}$' or jsonb_typeof(r.value)<>'string' or length(r.value#>>'{}')>10000) then raise exception 'INVALID_INPUT'; end if;
 if exists(select 1 from jsonb_each(p_responses) r where r.key::integer>=jsonb_array_length(a.doc->'questions')) then raise exception 'INVALID_INPUT'; end if;
 if now()<deadline then t.responses:=p_responses; end if;
 if p_finish or now()>=deadline then
   select coalesce(sum(case when jsonb_array_length(q->'options')>0 and t.responses->>(n-1)::text=q->>'answer' then coalesce((q->>'points')::numeric,1) else 0 end),0), coalesce(sum(coalesce((q->>'points')::numeric,1)),0)
   into earned,maximum from jsonb_array_elements(a.doc->'questions') with ordinality as x(q,n);
   t.finished_at:=least(now(),deadline); t.earned:=earned; t.score:=case when maximum>0 then round(earned/maximum*10,1) else 0 end; t.pending:=true;
 end if;
 update public.attempts set responses=t.responses,finished_at=t.finished_at,earned=t.earned,score=t.score,pending=t.pending where id=t.id returning * into t;
 return private.legacy_attempt_view(p_actor,t);
end $$;
revoke all on function public.academy_save_legacy_attempt(uuid,text,integer,jsonb,boolean) from public,anon;
grant execute on function public.academy_save_legacy_attempt(uuid,text,integer,jsonb,boolean) to authenticated,service_role;

create function public.academy_review_legacy_attempt(p_actor uuid,p_assessment text,p_student uuid,p_seq integer,p_score numeric,p_feedback text) returns jsonb
language plpgsql security definer set search_path='' as $$ declare t public.attempts; begin
 perform private.academy_assert_actor(p_actor);
 if not private.legacy_teacher(p_actor,p_assessment) then raise exception 'FORBIDDEN'; end if;
 if p_score not between 0 and 10 or p_score is null or length(p_feedback)>4000 then raise exception 'INVALID_INPUT'; end if;
 select * into t from public.attempts where assessment_id=p_assessment and student_key=p_student::text and seq=p_seq for update;
 if not found or t.finished_at is null then raise exception 'CONFLICT'; end if;
 update public.attempts set score=p_score,pending=false,feedback=p_feedback,released_at=now(),reviewer_id=p_actor where id=t.id returning * into t;
 insert into public.academy_audit_events(actor_id,operation,entity_id) values(p_actor,'release_legacy_grade',t.id);
 return private.legacy_attempt_view(p_actor,t);
end $$;
revoke all on function public.academy_review_legacy_attempt(uuid,text,uuid,integer,numeric,text) from public,anon;
grant execute on function public.academy_review_legacy_attempt(uuid,text,uuid,integer,numeric,text) to authenticated,service_role;

create function public.academy_remove_legacy(p_actor uuid,p_assessment text) returns void
language plpgsql security definer set search_path='' as $$ begin
 perform private.academy_assert_actor(p_actor);
 if not private.legacy_teacher(p_actor,p_assessment) then raise exception 'FORBIDDEN'; end if;
 if exists(select 1 from public.attempts where assessment_id=p_assessment) or exists(select 1 from public.assessment_student_versions where assessment_id=p_assessment) then raise exception 'CONFLICT'; end if;
 delete from public.assessments where id=p_assessment;
end $$;
revoke all on function public.academy_remove_legacy(uuid,text) from public,anon;
grant execute on function public.academy_remove_legacy(uuid,text) to authenticated,service_role;
commit;
