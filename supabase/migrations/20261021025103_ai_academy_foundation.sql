begin;
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create table public.academy_courses (
 id uuid primary key default gen_random_uuid(), slug text not null unique check(length(slug) between 1 and 100), title text not null,
 language text not null, level text not null, description text not null default '', status text not null default 'draft' check(status in ('draft','published','archived')),
 revision integer not null default 1 check(revision>0), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.academy_modules (
 id uuid primary key default gen_random_uuid(), course_id uuid not null references public.academy_courses(id), title text not null, position integer not null default 0 check(position>=0),
 revision integer not null default 1 check(revision>0), unique(id,course_id)
);
create table public.academy_classes (
 id uuid primary key default gen_random_uuid(), course_id uuid not null references public.academy_courses(id), title text not null,
 status text not null default 'active' check(status in ('active','closed')), revision integer not null default 1 check(revision>0), unique(id,course_id)
);
create table public.academy_plans (
 id uuid primary key default gen_random_uuid(), title text not null, description text not null default '', price_cents bigint check(price_cents>=0),
 currency text not null default 'BRL' check(currency ~ '^[A-Z]{3}$'), active boolean not null default true, revision integer not null default 1 check(revision>0)
);
create table public.academy_teaching_assignments (
 id uuid primary key default gen_random_uuid(), teacher_user_id uuid not null references auth.users(id), course_id uuid not null references public.academy_courses(id),
 class_id uuid, active boolean not null default true, revision integer not null default 1 check(revision>0), foreign key(class_id,course_id) references public.academy_classes(id,course_id),
 unique nulls not distinct(teacher_user_id,course_id,class_id)
);
create index academy_teachers_course on public.academy_teaching_assignments(course_id,class_id,teacher_user_id) where active;
create index academy_teachers_user on public.academy_teaching_assignments(teacher_user_id) where active;
create table public.academy_course_enrollments (
 id uuid primary key default gen_random_uuid(), student_user_id uuid not null references auth.users(id), course_id uuid not null references public.academy_courses(id),
 class_id uuid, plan_id uuid references public.academy_plans(id), status text not null default 'active' check(status in ('active','suspended','ended')),
 starts_at timestamptz, ends_at timestamptz, revision integer not null default 1 check(revision>0),
 check(ends_at is null or starts_at is null or ends_at>starts_at), foreign key(class_id,course_id) references public.academy_classes(id,course_id),
 unique nulls not distinct(student_user_id,course_id,class_id)
);
create index academy_course_enrollments_student on public.academy_course_enrollments(student_user_id,course_id,class_id);
create index academy_course_enrollments_class on public.academy_course_enrollments(course_id,class_id) where status='active';
create table public.academy_lessons (
 id uuid primary key default gen_random_uuid(), course_id uuid not null references public.academy_courses(id), module_id uuid not null,
 class_id uuid, teacher_user_id uuid references auth.users(id), kind text not null default 'recorded' check(kind in ('recorded','live')), title text not null,
 body text not null default '', transcript text not null default '', video_url text check(video_url is null or video_url ~ '^https://'),
 version integer not null default 1 check(version>0), status text not null default 'draft' check(status in ('draft','published','archived')),
 starts_at timestamptz, ended_at timestamptz, room_id text references public.rooms(id), position integer not null default 0 check(position>=0),
 updated_at timestamptz not null default now(), foreign key(module_id,course_id) references public.academy_modules(id,course_id), foreign key(class_id,course_id) references public.academy_classes(id,course_id)
);
create index academy_lessons_scope on public.academy_lessons(course_id,class_id,status,module_id,position);
create table public.academy_lesson_versions (
 lesson_id uuid not null references public.academy_lessons(id), version integer not null check(version>0), snapshot jsonb not null,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), primary key(lesson_id,version)
);
create table public.academy_materials (
 id uuid primary key default gen_random_uuid(), lesson_id uuid not null, lesson_version integer not null, storage_path text unique, mime_type text not null,
 size_bytes bigint not null default 0 check(size_bytes between 0 and 20971520), content_hash text,
 extraction_status text not null default 'pending' check(extraction_status in ('pending','processing','ready','needs_content','failed')),
 extracted_text jsonb, revision integer not null default 1 check(revision>0), foreign key(lesson_id,lesson_version) references public.academy_lesson_versions(lesson_id,version)
);
create table public.academy_lesson_progress (
 user_id uuid not null references auth.users(id), lesson_id uuid not null, version integer not null,
 started_at timestamptz not null default now(), completed_at timestamptz, primary key(user_id,lesson_id,version),
 foreign key(lesson_id,version) references public.academy_lesson_versions(lesson_id,version)
);
create index academy_progress_lesson on public.academy_lesson_progress(lesson_id,user_id);

-- Bounded, non-exposed helper avoids recursive membership policies. Identities
-- supplied by a worker are accepted only on a service_role connection.
create function private.academy_course_access(p_actor uuid,p_course uuid,p_class uuid,p_teach boolean default false)
returns boolean language sql stable security definer set search_path='' as $$
 select (p_actor=auth.uid() or current_setting('role',true)='service_role') and (
 exists(select 1 from public.user_roles r where r.user_id=p_actor and r.role='admin')
 or (exists(select 1 from public.user_roles r where r.user_id=p_actor and r.role='professor') and exists(
 select 1 from public.academy_teaching_assignments a where a.teacher_user_id=p_actor and a.course_id=p_course and a.active
 and (a.class_id is null or a.class_id=p_class or (not p_teach and p_class is null))))
 or (not p_teach and exists(select 1 from public.academy_course_enrollments e join public.academy_courses c on c.id=e.course_id
 where e.student_user_id=p_actor and e.course_id=p_course and e.status='active' and c.status='published'
 and (e.starts_at is null or e.starts_at<=now()) and (e.ends_at is null or e.ends_at>now()) and (p_class is null or e.class_id=p_class)))
 )
$$;
revoke all on function private.academy_course_access(uuid,uuid,uuid,boolean) from public,anon;
grant execute on function private.academy_course_access(uuid,uuid,uuid,boolean) to authenticated,service_role;

create function public.academy_authorize_scope(p_actor uuid,p_scope jsonb,p_access text)
returns boolean language plpgsql stable security invoker set search_path='' as $$
declare v_course uuid; v_class uuid; v_id uuid; v_lesson public.academy_lessons; v_teach boolean; v_count integer:=0;
begin
 if p_actor is null or (p_actor is distinct from auth.uid() and current_user<>'service_role') then return false; end if;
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
revoke all on function public.academy_authorize_scope(uuid,jsonb,text) from public,anon;
grant execute on function public.academy_authorize_scope(uuid,jsonb,text) to authenticated,service_role;

do $$ declare t text; begin
 foreach t in array array['academy_courses','academy_modules','academy_classes','academy_plans','academy_teaching_assignments','academy_course_enrollments','academy_lessons','academy_lesson_versions','academy_materials','academy_lesson_progress'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;
create policy academy_course_read on public.academy_courses for select to authenticated using(private.academy_course_access(auth.uid(),id,null,false));
create policy academy_module_read on public.academy_modules for select to authenticated using(private.academy_course_access(auth.uid(),course_id,null,false));
create policy academy_class_read on public.academy_classes for select to authenticated using(private.academy_course_access(auth.uid(),course_id,id,false));
create policy academy_assignment_read on public.academy_teaching_assignments for select to authenticated using(teacher_user_id=auth.uid() or public.has_role(auth.uid(),'admin'));
create policy academy_enrollment_read on public.academy_course_enrollments for select to authenticated using(student_user_id=auth.uid() or private.academy_course_access(auth.uid(),course_id,class_id,true));
create policy academy_plan_read on public.academy_plans for select to authenticated using(public.has_role(auth.uid(),'admin') or exists(select 1 from public.academy_course_enrollments e where e.plan_id=academy_plans.id and e.student_user_id=auth.uid()));
create policy academy_lesson_read on public.academy_lessons for select to authenticated using(private.academy_course_access(auth.uid(),course_id,class_id,true) or (status='published' and private.academy_course_access(auth.uid(),course_id,class_id,false)));
-- Historical bodies and extraction data are teacher-only; students read the
-- current published lesson and public material metadata through the backend.
create policy academy_version_read on public.academy_lesson_versions for select to authenticated using(exists(select 1 from public.academy_lessons l where l.id=lesson_id and private.academy_course_access(auth.uid(),l.course_id,l.class_id,true)));
create policy academy_material_read on public.academy_materials for select to authenticated using(exists(select 1 from public.academy_lessons l where l.id=lesson_id and l.version=lesson_version));
create policy academy_progress_read on public.academy_lesson_progress for select to authenticated using(user_id=auth.uid() or exists(select 1 from public.academy_lessons l where l.id=lesson_id and private.academy_course_access(auth.uid(),l.course_id,l.class_id,true)));
-- No browser writes to authoritative records; authenticated domain operations
-- perform bounded, audited writes after authorization and optimistic locking.
commit;
