begin;
-- Preserve the request role when called from a bounded SECURITY DEFINER policy.
create or replace function public.academy_authorize_scope(p_actor uuid,p_scope jsonb,p_access text)
returns boolean language plpgsql stable security invoker set search_path='' as $$
declare v_course uuid; v_class uuid; v_id uuid; v_lesson public.academy_lessons; v_teach boolean; v_count integer:=0;
begin
 if p_actor is null or (p_actor is distinct from auth.uid() and current_setting('role',true)<>'service_role') then return false; end if;
 if p_access not in ('read','teach','admin') then return false; end if;
 if p_access='admin' then return exists(select 1 from public.user_roles where user_id=p_actor and role='admin'); end if;
 v_teach:=p_access='teach';
 if v_teach and not exists(select 1 from public.user_roles where user_id=p_actor and role in ('professor','admin')) then return false; end if;
 v_course:=nullif(p_scope->>'courseId','')::uuid; v_class:=nullif(p_scope->>'classId','')::uuid;
 if v_class is not null then
   select course_id into v_course from public.academy_classes where id=v_class and (v_course is null or course_id=v_course);
   if not found then return false; end if;
 end if;
 if v_course is not null and not private.academy_course_access(p_actor,v_course,v_class,v_teach) then return false; end if;
 for v_id in select value::uuid from jsonb_array_elements_text(coalesce(p_scope->'lessonIds','[]'::jsonb)) loop
   v_count:=v_count+1;
   if v_count>60 then return false; end if;
   select * into v_lesson from public.academy_lessons where id=v_id;
   if not found or (v_course is not null and v_lesson.course_id<>v_course) or (v_class is not null and v_lesson.class_id is not null and v_lesson.class_id<>v_class)
      or not private.academy_course_access(p_actor,v_lesson.course_id,v_lesson.class_id,v_teach) then return false; end if;
   if not v_teach and not private.academy_course_access(p_actor,v_lesson.course_id,v_lesson.class_id,true) and v_lesson.status<>'published' then return false; end if;
 end loop;
 -- Empty context is valid for reading one's own support/progress context only.
 return not v_teach or v_course is not null or v_count>0 or exists(select 1 from public.user_roles where user_id=p_actor and role='admin');
exception when invalid_text_representation then return false;
end $$;
create table public.assessment_drafts (
 id uuid primary key, root_id uuid not null, owner_id uuid not null references auth.users(id), course_id uuid not null references public.academy_courses(id), class_id uuid,
 revision integer not null check(revision>0), state text not null check(state in ('draft','in_review','published','archived')), doc jsonb not null,
 created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
 foreign key(class_id,course_id) references public.academy_classes(id,course_id)
);
create index assessment_drafts_owner on public.assessment_drafts(owner_id,id);
create index assessment_drafts_root on public.assessment_drafts(root_id);
alter table public.assessment_student_versions alter column assessment_id drop not null;
alter table public.assessment_student_versions add column draft_id uuid references public.assessment_drafts(id);
alter table public.assessment_student_versions add constraint assessment_version_origin check ((assessment_id is null) <> (draft_id is null));
create unique index assessment_one_publication_per_draft on public.assessment_student_versions(draft_id) where draft_id is not null;
create table public.assessment_versions (
 id uuid primary key references public.assessment_student_versions(id), draft_id uuid not null references public.assessment_drafts(id), root_id uuid not null,
 version integer not null check(version>0), sources jsonb not null, audience jsonb not null, created_by uuid not null references auth.users(id), unique(root_id,version)
);
create index assessment_versions_draft on public.assessment_versions(draft_id);
create table public.assessment_answer_keys (
 version_id uuid not null references public.assessment_versions(id), question_id text not null, answer_key jsonb not null, primary key(version_id,question_id)
);

create function private.assessment_teacher(p_actor uuid,p_draft uuid) returns boolean language sql stable security definer set search_path='' as $$
 select (p_actor=auth.uid() or current_setting('role',true)='service_role') and exists(select 1 from public.assessment_drafts d
 where d.id=p_draft and (d.owner_id=p_actor or public.has_role(p_actor,'admin'))
 and public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',d.course_id,'classId',d.class_id,'lessonIds',d.doc->'lessonIds'),'teach'))
$$;
revoke all on function private.assessment_teacher(uuid,uuid) from public,anon;
grant execute on function private.assessment_teacher(uuid,uuid) to authenticated,service_role;

create function private.assessment_version_access(p_actor uuid,p_version uuid) returns boolean language plpgsql stable security definer set search_path='' as $$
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
 for lid in select value::uuid from jsonb_array_elements_text(v.public_doc->'lessonIds') loop
   select * into l from public.academy_lessons where id=lid;
   if a->>'releaseRule'='lesson_completed' and not exists(select 1 from public.academy_lesson_progress where user_id=p_actor and lesson_id=lid and version=l.version and completed_at is not null) then return false; end if;
   if a->>'releaseRule'='live_ended' and (l.kind<>'live' or l.ended_at is null or l.ended_at>clock_timestamp()) then return false; end if;
 end loop;
 return true;
end $$;
revoke all on function private.assessment_version_access(uuid,uuid) from public,anon;
grant execute on function private.assessment_version_access(uuid,uuid) to authenticated,service_role;

do $$ declare t text; begin
 foreach t in array array['assessment_drafts','assessment_versions','assessment_answer_keys'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;
create policy assessment_draft_teacher on public.assessment_drafts for select to authenticated using(private.assessment_teacher(auth.uid(),id));
create policy assessment_version_teacher on public.assessment_versions for select to authenticated using(private.assessment_teacher(auth.uid(),draft_id));
create policy assessment_key_teacher on public.assessment_answer_keys for select to authenticated using(exists(select 1 from public.assessment_versions v where v.id=version_id and private.assessment_teacher(auth.uid(),v.draft_id)));
create policy assessment_public_canonical on public.assessment_student_versions for select to authenticated using(private.assessment_version_access(auth.uid(),id));
create policy assessment_recipient_canonical on public.assessment_recipients for select to authenticated using(student_user_id=auth.uid() and private.assessment_version_access(auth.uid(),version_id));

create function private.assessment_freeze_version() returns trigger language plpgsql set search_path='' as $$ begin raise exception 'CONFLICT'; end $$;
revoke all on function private.assessment_freeze_version() from public,anon,authenticated;
create trigger immutable_assessment_version before update or delete on public.assessment_versions for each row execute function private.assessment_freeze_version();
create trigger immutable_assessment_key before update or delete on public.assessment_answer_keys for each row execute function private.assessment_freeze_version();
create function private.assessment_freeze_public() returns trigger language plpgsql set search_path='' as $$ begin
 if old.draft_id is not null and (tg_op='DELETE' or (to_jsonb(new)-'active') is distinct from (to_jsonb(old)-'active')) then raise exception 'CONFLICT'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
revoke all on function private.assessment_freeze_public() from public,anon,authenticated;
create trigger immutable_canonical_public before update or delete on public.assessment_student_versions for each row execute function private.assessment_freeze_public();

create function public.assessment_save_draft(p_actor uuid,p_doc jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare old public.assessment_drafts; v_id uuid; root uuid; rev integer; doc jsonb; parent uuid; s jsonb; text_value text; hash text; snap jsonb;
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
   if s->>'materialId' is not null then raise exception 'INVALID_INPUT'; end if;
   select snapshot into snap from public.academy_lesson_versions where lesson_id=(s->>'lessonId')::uuid and version=(s->>'lessonVersion')::integer;
   if not found or not p_doc->'lessonIds' ? (s->>'lessonId') then raise exception 'INVALID_INPUT'; end if;
   text_value:=case when s->>'id' like '%:body:%' then btrim(snap->>'body') when s->>'id' like '%:transcript:%' then btrim(snap->>'transcript') else null end;
   hash:=encode(sha256(convert_to(text_value,'UTF8')),'hex');
   if text_value is null or text_value='' or s->>'text' is distinct from text_value or s->>'contentHash' is distinct from hash
   or s->>'id' is distinct from ('lesson:'||(s->>'lessonId')||':'||(s->>'lessonVersion')||':'||case when s->>'id' like '%:body:%' then 'body' else 'transcript' end||':'||hash) then raise exception 'INVALID_INPUT'; end if;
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
revoke all on function public.assessment_save_draft(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.assessment_save_draft(uuid,jsonb) to service_role;

create function public.assessment_publish(p_actor uuid,p_draft uuid,p_expected integer,p_audience jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare d public.assessment_drafts; v_id uuid:=gen_random_uuid(); n integer; doc jsonb; q jsonb; recipients uuid[]; student uuid; target_class uuid; now_at timestamptz:=clock_timestamp();
begin
 select * into d from public.assessment_drafts where id=p_draft for update;
 if not found or not private.assessment_teacher(p_actor,p_draft) then raise exception 'FORBIDDEN'; end if;
 if d.revision<>p_expected or d.state not in ('draft','in_review') then raise exception 'CONFLICT'; end if;
 target_class:=coalesce(d.class_id,(p_audience->>'classId')::uuid);
 if d.class_id is not null and (p_audience->>'classId')::uuid is not null and d.class_id<>(p_audience->>'classId')::uuid then raise exception 'FORBIDDEN'; end if;
 if target_class is not null and not exists(select 1 from public.academy_classes where id=target_class and course_id=d.course_id and status='active') then raise exception 'FORBIDDEN'; end if;
 if not private.academy_course_access(p_actor,d.course_id,target_class,true) then raise exception 'FORBIDDEN'; end if;
 if p_audience->>'dueAt' is not null and (p_audience->>'dueAt')::timestamptz<=(p_audience->>'availableAt')::timestamptz then raise exception 'INVALID_INPUT'; end if;
 if p_audience->>'kind'='class' then
   if target_class is null then raise exception 'INVALID_INPUT'; end if;
   select array_agg(distinct student_user_id) into recipients from public.academy_course_enrollments where course_id=d.course_id and class_id=target_class and status='active' and (starts_at is null or starts_at<=now_at) and (ends_at is null or ends_at>now_at);
 elsif p_audience->>'kind'='students' then select array_agg(distinct value::uuid) into recipients from jsonb_array_elements_text(p_audience->'studentIds');
 else raise exception 'INVALID_INPUT'; end if;
 if coalesce(cardinality(recipients),0) not between 1 and 1000 then raise exception 'INVALID_INPUT'; end if;
 foreach student in array recipients loop
   if not exists(select 1 from public.academy_course_enrollments where student_user_id=student and course_id=d.course_id and (target_class is null or class_id=target_class) and status='active' and (starts_at is null or starts_at<=now_at) and (ends_at is null or ends_at>now_at)) then raise exception 'FORBIDDEN'; end if;
   if not public.academy_authorize_scope(student,jsonb_build_object('courseId',d.course_id,'classId',target_class,'lessonIds',d.doc->'lessonIds'),'read') then raise exception 'FORBIDDEN'; end if;
 end loop;
 perform pg_advisory_xact_lock(hashtextextended('assessment-root:'||d.root_id::text,0));
 select coalesce(max(version),0)+1 into n from public.assessment_versions where root_id=d.root_id;
 select jsonb_agg(jsonb_build_object('id',x->'id','q',x->'q','options',x->'options','points',x->'points','kind',x->'kind') order by ord) into q from jsonb_array_elements(d.doc->'questions') with ordinality a(x,ord);
 doc:=jsonb_build_object('id',v_id,'versionId',v_id,'draftId',d.id,'version',n,'courseId',d.course_id,'classId',target_class,'lessonIds',d.doc->'lessonIds','title',d.doc->'title','instructions',d.doc->'instructions','kind',d.doc->'kind','rules',d.doc->'rules','audience',p_audience-'studentIds'-'kind'-'classId','questions',q,'createdAt',now_at);
 insert into public.assessment_student_versions(id,assessment_id,draft_id,version,course_id,class_id,public_doc) values(v_id,null,d.id,n,d.course_id,target_class,doc);
 insert into public.assessment_versions(id,draft_id,root_id,version,sources,audience,created_by) values(v_id,d.id,d.root_id,n,d.doc->'sources',p_audience,p_actor);
 insert into public.assessment_answer_keys(version_id,question_id,answer_key) select v_id,x->>'id',x->'answerKey' from jsonb_array_elements(d.doc->'questions') x;
 insert into public.assessment_recipients(version_id,student_user_id) select v_id,unnest(recipients);
 update public.assessment_drafts set state='published',revision=revision+1,doc=d.doc||jsonb_build_object('state','published','revision',revision+1),updated_at=now_at where id=d.id;
 return doc;
exception when invalid_text_representation or numeric_value_out_of_range or foreign_key_violation then raise exception 'INVALID_INPUT';
end $$;
revoke all on function public.assessment_publish(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.assessment_publish(uuid,uuid,integer,jsonb) to service_role;

create function public.assessment_teacher_draft(p_actor uuid,p_id uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$ begin
 if not private.assessment_teacher(p_actor,p_id) then raise exception 'FORBIDDEN'; end if;
 return (select doc from public.assessment_drafts where id=p_id);
end $$;
create function public.assessment_public_version(p_actor uuid,p_id uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$ begin
 if not private.assessment_version_access(p_actor,p_id) then raise exception 'FORBIDDEN'; end if;
 return (select public_doc from public.assessment_student_versions where id=p_id);
end $$;
revoke all on function public.assessment_teacher_draft(uuid,uuid),public.assessment_public_version(uuid,uuid) from public,anon,authenticated;
grant execute on function public.assessment_teacher_draft(uuid,uuid),public.assessment_public_version(uuid,uuid) to service_role;
commit;
