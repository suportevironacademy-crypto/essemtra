begin;
create table public.academy_audit_events (
 id uuid primary key default gen_random_uuid(), actor_id uuid not null references auth.users(id), operation text not null,
 entity_id uuid, created_at timestamptz not null default now()
);
alter table public.academy_audit_events enable row level security;
revoke all on public.academy_audit_events from public,anon,authenticated;
grant select on public.academy_audit_events to authenticated;
grant all on public.academy_audit_events to service_role;
create policy academy_audit_admin on public.academy_audit_events for select to authenticated using(public.has_role(auth.uid(),'admin'));

create function private.academy_assert_actor(p_actor uuid) returns void
language plpgsql stable security definer set search_path='' as $$ begin
 if p_actor is null or (p_actor is distinct from auth.uid() and current_setting('role',true)<>'service_role')
 or not exists(select 1 from public.user_roles where user_id=p_actor) then raise exception 'UNAUTHORIZED'; end if;
end $$;
revoke all on function private.academy_assert_actor(uuid) from public,anon;
grant execute on function private.academy_assert_actor(uuid) to authenticated,service_role;

create function public.academy_catalog_page(p_actor uuid,p_course uuid default null,p_cursor uuid default null,p_limit integer default 20)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform private.academy_assert_actor(p_actor);
 if p_limit not between 1 and 100 then raise exception 'INVALID_INPUT'; end if;
 with visible as materialized (
 select c.* from public.academy_courses c where (p_course is null or c.id=p_course) and (p_cursor is null or c.id>p_cursor)
 and private.academy_course_access(p_actor,c.id,null,false) order by c.id limit p_limit+1
 ), page as materialized(select * from visible order by id limit p_limit),
 lessons as materialized(select l.* from public.academy_lessons l join page c on c.id=l.course_id where
 private.academy_course_access(p_actor,l.course_id,l.class_id,true) or (l.status='published' and private.academy_course_access(p_actor,l.course_id,l.class_id,false)))
 select jsonb_build_object(
 'courses',coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from page c),'[]'::jsonb),
 'modules',coalesce((select jsonb_agg(to_jsonb(m) order by m.position,m.id) from public.academy_modules m join page c on c.id=m.course_id),'[]'::jsonb),
 'lessons',coalesce((select jsonb_agg(to_jsonb(l) order by l.position,l.id) from lessons l),'[]'::jsonb),
 'classes',coalesce((select jsonb_agg(to_jsonb(t) order by t.title,t.id) from public.academy_classes t join page c on c.id=t.course_id where private.academy_course_access(p_actor,t.course_id,t.id,false)),'[]'::jsonb),
 'assignments',coalesce((select jsonb_agg(to_jsonb(a)) from public.academy_teaching_assignments a join page c on c.id=a.course_id where a.teacher_user_id=p_actor or exists(select 1 from public.user_roles r where r.user_id=p_actor and r.role='admin')),'[]'::jsonb),
 'enrollments',coalesce((select jsonb_agg(to_jsonb(e)) from public.academy_course_enrollments e join page c on c.id=e.course_id where e.student_user_id=p_actor or private.academy_course_access(p_actor,e.course_id,e.class_id,true)),'[]'::jsonb),
 'plans',coalesce((select jsonb_agg(to_jsonb(p)) from public.academy_plans p where exists(select 1 from public.user_roles r where r.user_id=p_actor and r.role='admin') or exists(select 1 from public.academy_course_enrollments e where e.plan_id=p.id and e.student_user_id=p_actor)),'[]'::jsonb),
 'materials',coalesce((select jsonb_agg(to_jsonb(m)-'extracted_text') from public.academy_materials m join lessons l on l.id=m.lesson_id and l.version=m.lesson_version),'[]'::jsonb),
 'progress',coalesce((select jsonb_agg(to_jsonb(p)) from public.academy_lesson_progress p join lessons l on l.id=p.lesson_id where p.user_id=p_actor or private.academy_course_access(p_actor,l.course_id,l.class_id,true)),'[]'::jsonb),
 'nextCursor',case when (select count(*) from visible)>p_limit then (select id from page order by id desc limit 1) else null end
 ) into result;
 return result;
end $$;
revoke all on function public.academy_catalog_page(uuid,uuid,uuid,integer) from public,anon;
grant execute on function public.academy_catalog_page(uuid,uuid,uuid,integer) to authenticated,service_role;

create function public.academy_save_catalog(p_actor uuid,p_entity text,p_record jsonb,p_expected integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_table text; v_id uuid; v_course uuid; v_class uuid; v_old jsonb; v_new jsonb; v_admin boolean; v_columns text; v_counter text;
begin
 perform private.academy_assert_actor(p_actor);
 if p_expected<0 then raise exception 'INVALID_INPUT'; end if;
 v_admin:=exists(select 1 from public.user_roles where user_id=p_actor and role='admin');
 v_table:=case p_entity when 'course' then 'academy_courses' when 'module' then 'academy_modules' when 'lesson' then 'academy_lessons'
 when 'material' then 'academy_materials' when 'class' then 'academy_classes' when 'assignment' then 'academy_teaching_assignments'
 when 'enrollment' then 'academy_course_enrollments' when 'plan' then 'academy_plans' end;
 if v_table is null then raise exception 'INVALID_INPUT'; end if;
 v_id:=(p_record->>'id')::uuid;
 if v_id is null then raise exception 'INVALID_INPUT'; end if;
 execute format('select to_jsonb(t) from public.%I t where id=$1 for update',v_table) into v_old using v_id;
 if p_expected=0 and v_old is not null then raise exception 'CONFLICT'; end if;
 if p_expected>0 and v_old is null then raise exception 'NOT_FOUND'; end if;
 v_counter:=case when p_entity='lesson' then 'version' else 'revision' end;
 if v_old is not null and (v_old->>v_counter)::integer<>p_expected then raise exception 'CONFLICT'; end if;
 -- A record cannot be moved out of the hierarchy that authorized its creation.
 if v_old is not null and ((v_old->>'course_id') is distinct from (p_record->>'course_id') or (v_old->>'module_id') is distinct from (p_record->>'module_id') or (v_old->>'lesson_id') is distinct from (p_record->>'lesson_id')) then raise exception 'INVALID_INPUT'; end if;
 if p_entity in ('course','class','assignment','enrollment','plan') and not v_admin then raise exception 'FORBIDDEN'; end if;
 if p_entity in ('module','lesson') then
   v_course:=(p_record->>'course_id')::uuid; v_class:=(p_record->>'class_id')::uuid;
   if not private.academy_course_access(p_actor,v_course,v_class,true) then raise exception 'FORBIDDEN'; end if;
   if v_old is not null and not private.academy_course_access(p_actor,v_course,(v_old->>'class_id')::uuid,true) then raise exception 'FORBIDDEN'; end if;
 end if;
 if p_entity='material' then
   select course_id,class_id into v_course,v_class from public.academy_lessons where id=(p_record->>'lesson_id')::uuid and version=(p_record->>'lesson_version')::integer;
   if not found or not private.academy_course_access(p_actor,v_course,v_class,true) then raise exception 'FORBIDDEN'; end if;
   if p_record->>'storage_path' is not null and p_record->>'storage_path' not like (p_record->>'lesson_id')||'/%' then raise exception 'INVALID_INPUT'; end if;
   p_record:=p_record||jsonb_build_object('extraction_status','pending','content_hash',null);
 end if;
 if p_entity='assignment' and not exists(select 1 from public.user_roles where user_id=(p_record->>'teacher_user_id')::uuid and role in ('professor','admin')) then raise exception 'INVALID_INPUT'; end if;
 if p_entity='enrollment' and not exists(select 1 from public.user_roles where user_id=(p_record->>'student_user_id')::uuid and role='aluno') then raise exception 'INVALID_INPUT'; end if;
 if p_entity='lesson' and p_record->>'teacher_user_id' is not null and not exists(select 1 from public.academy_teaching_assignments a join public.user_roles r on r.user_id=a.teacher_user_id and r.role in ('professor','admin') where a.teacher_user_id=(p_record->>'teacher_user_id')::uuid and a.course_id=v_course and a.active and (a.class_id is null or a.class_id=v_class)) then raise exception 'INVALID_INPUT'; end if;
 p_record:=p_record||jsonb_build_object(v_counter,p_expected+1,'id',v_id);
 select string_agg(format('%I',column_name),',' order by ordinal_position) into v_columns from information_schema.columns where table_schema='public' and table_name=v_table and column_name not in ('created_at','updated_at','extracted_text') and (p_expected=0 or column_name<>'id');
 if p_expected=0 then
   execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I,$1) returning to_jsonb(%1$I.*)',v_table,v_columns) into v_new using p_record;
 else
   execute format('update public.%1$I set (%2$s)=(select %2$s from jsonb_populate_record(null::public.%1$I,$1)) where id=$2 returning to_jsonb(%1$I.*)',v_table,v_columns) into v_new using p_record,v_id;
 end if;
 if p_entity='lesson' then insert into public.academy_lesson_versions(lesson_id,version,snapshot,created_by) values(v_id,p_expected+1,v_new,p_actor); end if;
 insert into public.academy_audit_events(actor_id,operation,entity_id) values(p_actor,'save_'||p_entity,v_id);
 return v_new-'extracted_text';
exception when unique_violation then raise exception 'CONFLICT';
 when invalid_text_representation or check_violation or not_null_violation or foreign_key_violation then raise exception 'INVALID_INPUT';
end $$;
revoke all on function public.academy_save_catalog(uuid,text,jsonb,integer) from public,anon;
grant execute on function public.academy_save_catalog(uuid,text,jsonb,integer) to authenticated,service_role;

create function public.academy_complete_lesson(p_actor uuid,p_lesson uuid,p_version integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_lesson public.academy_lessons; result jsonb;
begin
 perform private.academy_assert_actor(p_actor);
 select * into v_lesson from public.academy_lessons where id=p_lesson for share;
 if not found or v_lesson.status<>'published' or not exists(select 1 from public.academy_course_enrollments e join public.academy_courses c on c.id=e.course_id where e.student_user_id=p_actor and e.course_id=v_lesson.course_id and c.status='published' and e.status='active' and (e.starts_at is null or e.starts_at<=now()) and (e.ends_at is null or e.ends_at>now()) and (v_lesson.class_id is null or e.class_id=v_lesson.class_id)) then raise exception 'FORBIDDEN'; end if;
 if v_lesson.version<>p_version then raise exception 'CONFLICT'; end if;
 insert into public.academy_lesson_progress(user_id,lesson_id,version,completed_at) values(p_actor,p_lesson,p_version,now()) on conflict(user_id,lesson_id,version) do update set completed_at=coalesce(academy_lesson_progress.completed_at,excluded.completed_at);
 select to_jsonb(p) into result from public.academy_lesson_progress p where p.user_id=p_actor and p.lesson_id=p_lesson and p.version=p_version;
 return result;
end $$;
revoke all on function public.academy_complete_lesson(uuid,uuid,integer) from public,anon;
grant execute on function public.academy_complete_lesson(uuid,uuid,integer) to authenticated,service_role;

create function public.academy_people(p_actor uuid,p_role public.app_role) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform private.academy_assert_actor(p_actor);
 if not exists(select 1 from public.user_roles where user_id=p_actor and role='admin') then raise exception 'FORBIDDEN'; end if;
 if p_role not in ('aluno','professor') then raise exception 'INVALID_INPUT'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('userId',p.id,'displayName',p.display_name,'roles',(select jsonb_agg(r.role order by r.role) from public.user_roles r where r.user_id=p.id)) order by p.display_name,p.id),'[]'::jsonb) into result
 from public.profiles p where exists(select 1 from public.user_roles r where r.user_id=p.id and r.role=p_role);
 return result;
end $$;
revoke all on function public.academy_people(uuid,public.app_role) from public,anon;
grant execute on function public.academy_people(uuid,public.app_role) to authenticated,service_role;

create function public.academy_set_teacher(p_actor uuid,p_user uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$ begin
 perform private.academy_assert_actor(p_actor);
 if not exists(select 1 from public.user_roles where user_id=p_actor and role='admin') then raise exception 'FORBIDDEN'; end if;
 if p_enabled then insert into public.user_roles(user_id,role) values(p_user,'professor') on conflict do nothing;
 else delete from public.user_roles where user_id=p_user and role='professor'; end if;
 insert into public.academy_audit_events(actor_id,operation,entity_id) values(p_actor,case when p_enabled then 'grant_teacher' else 'revoke_teacher' end,p_user);
end $$;
revoke all on function public.academy_set_teacher(uuid,uuid,boolean) from public,anon;
grant execute on function public.academy_set_teacher(uuid,uuid,boolean) to authenticated,service_role;

alter table public.academy_courses add check(length(trim(title)) between 1 and 300), add check(length(description)<=20000), add check(slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
alter table public.academy_modules add check(length(trim(title)) between 1 and 300);
alter table public.academy_classes add check(length(trim(title)) between 1 and 300);
alter table public.academy_lessons add check(length(trim(title)) between 1 and 300), add check(length(body)<=300000), add check(length(transcript)<=300000);
alter table public.academy_plans add check(length(trim(title)) between 1 and 300), add check(length(description)<=10000);
commit;
