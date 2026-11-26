-- Applied only by scripts/ai-db-local.mjs with an explicit loopback URL.
begin;
insert into auth.users(id, email, raw_user_meta_data) values
 ('10000000-0000-4000-8000-000000000001','a@vyron.test','{"display_name":"Aluno A"}'),
 ('10000000-0000-4000-8000-000000000002','b@vyron.test','{"display_name":"Aluno B"}'),
 ('10000000-0000-4000-8000-000000000003','teacher@vyron.test','{"display_name":"Professor"}'),
 ('10000000-0000-4000-8000-000000000004','unassigned@vyron.test','{"display_name":"Professor sem vínculo"}'),
 ('10000000-0000-4000-8000-000000000005','admin@vyron.test','{"display_name":"Administrador"}') on conflict(id) do nothing;
insert into public.user_roles(user_id,role) values
 ('10000000-0000-4000-8000-000000000003','professor'), ('10000000-0000-4000-8000-000000000004','professor'), ('10000000-0000-4000-8000-000000000005','admin') on conflict do nothing;
insert into public.academy_courses(id,slug,title,language,level,status) values
 ('20000000-0000-4000-8000-000000000001','curso-a','Curso A','Inglês','A1','published'),
 ('20000000-0000-4000-8000-000000000002','curso-b','Curso B','Inglês','A1','published') on conflict(id) do nothing;
insert into public.academy_modules(id,course_id,title) values
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Módulo A'),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','Módulo B') on conflict(id) do nothing;
insert into public.academy_lessons(id,course_id,module_id,title,body,status) values
 ('40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','Aula A','Official source A','published'),
 ('40000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','Aula B','Private source B','published') on conflict(id) do nothing;
insert into public.academy_lesson_versions(lesson_id,version,snapshot,created_by)
 select id,version,to_jsonb(l),'10000000-0000-4000-8000-000000000005' from public.academy_lessons l on conflict do nothing;
insert into public.academy_course_enrollments(student_user_id,course_id) values
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001'),
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002') on conflict do nothing;
insert into public.academy_teaching_assignments(teacher_user_id,course_id) values
 ('10000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001') on conflict do nothing;
commit;
