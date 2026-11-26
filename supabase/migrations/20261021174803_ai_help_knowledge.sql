begin;
create table public.ai_help_articles(id uuid primary key,revision integer not null check(revision>0),slug text not null unique,title text not null,body text not null,tags text[] not null default '{}',status text not null check(status in ('draft','published')),updated_by uuid not null references auth.users(id),updated_at timestamptz not null default clock_timestamp(),search_document tsvector generated always as (to_tsvector('portuguese'::regconfig,title||' '||body)) stored);
create index ai_help_search on public.ai_help_articles using gin(search_document);
alter table public.ai_help_articles enable row level security;
revoke all on public.ai_help_articles from public,anon,authenticated;
grant select on public.ai_help_articles to authenticated;
grant all on public.ai_help_articles to service_role;
create policy published_help_or_admin on public.ai_help_articles for select to authenticated using(status='published' or public.has_role((select auth.uid()),'admin'));
create function public.ai_save_help_article(p_actor uuid,p_doc jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare old public.ai_help_articles; saved public.ai_help_articles; begin
 perform private.ai_assert_admin(p_actor);
 perform pg_advisory_xact_lock(hashtextextended('help:'||(p_doc->>'id'),0));
 select * into old from public.ai_help_articles where id=(p_doc->>'id')::uuid for update;
 if coalesce(old.revision,0)<>(p_doc->>'revision')::integer then raise exception 'CONFLICT'; end if;
 if length(p_doc->>'title') not between 1 and 300 or length(p_doc->>'body') not between 1 and 40000 or p_doc->>'slug' !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or p_doc->>'status' not in ('draft','published') then raise exception 'INVALID_INPUT'; end if;
 insert into public.ai_help_articles(id,revision,slug,title,body,tags,status,updated_by) values((p_doc->>'id')::uuid,coalesce(old.revision,0)+1,p_doc->>'slug',p_doc->>'title',p_doc->>'body',array(select jsonb_array_elements_text(p_doc->'tags')),p_doc->>'status',p_actor)
 on conflict(id) do update set revision=excluded.revision,slug=excluded.slug,title=excluded.title,body=excluded.body,tags=excluded.tags,status=excluded.status,updated_by=p_actor,updated_at=clock_timestamp() returning * into saved;
 return to_jsonb(saved)-array['updated_by','updated_at','search_document'];
end $$;
revoke all on function public.ai_save_help_article(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ai_save_help_article(uuid,jsonb) to service_role;
create function public.ai_support_context(p_actor uuid,p_master boolean default true,p_sections text[] default array['enrollments','plans','progress','grades','nextLessons']) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d jsonb; version bigint; output jsonb; section text; flag text; allowed boolean; data jsonb; pending integer; begin
 if not public.academy_authorize_scope(p_actor,jsonb_build_object('lessonIds','[]'::jsonb),'read') then raise exception 'FORBIDDEN'; end if;
 select c.document,s.version into d,version from private.ai_config_state s join public.ai_configurations c on c.version=s.version where s.id;
 output:=jsonb_build_object('userId',p_actor,'asOf',clock_timestamp(),'configVersion',version);
 foreach section in array p_sections loop
  if section not in ('enrollments','plans','progress','grades','nextLessons') then raise exception 'INVALID_INPUT'; end if;
  flag:=case section when 'plans' then 'read_plan' when 'progress' then 'read_progress' when 'grades' then 'read_grades' else 'read_student_context' end;
  allowed:=coalesce((d->>'enabled')::boolean,false) and d->'connection'->>'status'='ok' and (not p_master or coalesce((d->'permissions'->>'read_student_context')::boolean,false)) and coalesce((d->'permissions'->>flag)::boolean,false);
  if not allowed then output:=output||jsonb_build_object(section,jsonb_build_object('state','not_permitted','data',null)); continue; end if;
  data:=null;
  if section='enrollments' then
   select jsonb_agg(jsonb_build_object('id',e.id,'courseId',e.course_id,'courseTitle',c.title,'classId',e.class_id,'status',e.status) order by e.id) into data from (select * from public.academy_course_enrollments where student_user_id=p_actor order by id limit 100) e join public.academy_courses c on c.id=e.course_id;
  elsif section='plans' then
   select jsonb_agg(jsonb_build_object('id',p.id,'title',p.title,'priceCents',p.price_cents,'currency',p.currency,'active',p.active) order by p.id) into data from public.academy_plans p where p.id in (select e.plan_id from public.academy_course_enrollments e where e.student_user_id=p_actor) limit 100;
  elsif section='progress' then
   select jsonb_agg(jsonb_build_object('lessonId',p.lesson_id,'version',p.version,'completedAt',p.completed_at) order by p.lesson_id) into data from (select p.* from public.academy_lesson_progress p join public.academy_lessons l on l.id=p.lesson_id and l.version=p.version where p.user_id=p_actor and public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',l.course_id,'classId',l.class_id,'lessonIds',jsonb_build_array(l.id)),'read') order by p.lesson_id limit 100) p;
  elsif section='nextLessons' then
   select jsonb_agg(jsonb_build_object('lessonId',l.id,'courseId',l.course_id,'title',l.title,'startsAt',l.starts_at) order by l.starts_at,l.id) into data from (
    select l.* from public.academy_lessons l where l.kind='live' and l.status='published' and l.starts_at>clock_timestamp() and l.ended_at is null
    and ((l.teacher_user_id=p_actor and public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',l.course_id,'classId',l.class_id,'lessonIds',jsonb_build_array(l.id)),'teach')) or exists(select 1 from public.academy_course_enrollments e where e.student_user_id=p_actor and e.course_id=l.course_id and e.status='active' and (e.starts_at is null or e.starts_at<=clock_timestamp()) and (e.ends_at is null or e.ends_at>clock_timestamp()) and (l.class_id is null or e.class_id=l.class_id)))
    and public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',l.course_id,'classId',l.class_id,'lessonIds',jsonb_build_array(l.id)),'read') order by l.starts_at,l.id limit 10) l;
  elsif section='grades' then
   select count(*) into pending from public.assessment_attempts a where a.student_user_id=p_actor and a.status='submitted' and a.current_review_id is null and private.assessment_version_access(p_actor,a.version_id);
   select jsonb_agg(jsonb_build_object('attemptId',a.id,'versionId',a.version_id,'title',v.public_doc->>'title','score',r.doc->'score','maxScore',r.doc->'maxScore','normalizedScore',r.doc->'normalizedScore','feedback',r.doc->>'feedback','releasedAt',r.doc->>'releasedAt','lessonIds',v.public_doc->'lessonIds') order by a.finished_at desc,a.id) into data
   from (select a.* from public.assessment_attempts a where a.student_user_id=p_actor and a.current_review_id is not null and private.assessment_version_access(p_actor,a.version_id) order by a.finished_at desc,a.id limit 20) a join public.assessment_grade_reviews r on r.id=a.current_review_id and r.attempt_id=a.id join public.assessment_student_versions v on v.id=a.version_id;
   if data is not null or pending>0 then data:=jsonb_build_object('released',coalesce(data,'[]'::jsonb),'pendingCount',pending); end if;
  end if;
  output:=output||jsonb_build_object(section,jsonb_build_object('state',case when data is null then 'not_recorded' else 'available' end,'data',data));
 end loop;
 return output;
end $$;
revoke all on function public.ai_support_context(uuid,boolean,text[]) from public,anon,authenticated;
grant execute on function public.ai_support_context(uuid,boolean,text[]) to service_role;
create function public.ai_recommendation_candidates(p_actor uuid,p_lessons uuid[] default null,p_use_progress boolean default false) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d jsonb; result jsonb; begin
 if not public.academy_authorize_scope(p_actor,jsonb_build_object('lessonIds','[]'::jsonb),'read') then raise exception 'FORBIDDEN'; end if;
 select c.document into d from private.ai_config_state s join public.ai_configurations c on c.version=s.version where s.id;
 if not coalesce((d->>'enabled')::boolean,false) then raise exception 'AI_DISABLED'; end if;
 if not coalesce((d->'permissions'->>'recommend_content')::boolean,false) or (p_use_progress and not coalesce((d->'permissions'->>'read_progress')::boolean,false)) then raise exception 'TOOL_DISABLED'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('lessonId',l.id,'courseId',l.course_id,'title',l.title,'version',l.version)),'[]'::jsonb) into result from (select l.* from public.academy_lessons l where l.status='published' and (p_lessons is null or l.id=any(p_lessons)) and public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',l.course_id,'classId',l.class_id,'lessonIds',jsonb_build_array(l.id)),'read')
 and (not p_use_progress or not exists(select 1 from public.academy_lesson_progress p where p.user_id=p_actor and p.lesson_id=l.id and p.version=l.version and p.completed_at is not null)) order by l.position,l.id limit 10) l;
 return result;
end $$;
revoke all on function public.ai_recommendation_candidates(uuid,uuid[],boolean) from public,anon,authenticated;
grant execute on function public.ai_recommendation_candidates(uuid,uuid[],boolean) to service_role;
create function private.ai_assert_material_search_enabled() returns void language plpgsql stable security definer set search_path='' as $$
declare d jsonb; begin
 select c.document into d from public.ai_configurations c join private.ai_config_state s on s.version=c.version where s.id;
 if not coalesce((d->>'enabled')::boolean,false) then raise exception 'AI_DISABLED'; end if;
 if not coalesce((d->'permissions'->>'search_materials')::boolean,false) then raise exception 'TOOL_DISABLED'; end if;
 if d->'connection'->>'status'<>'ok' then raise exception 'PROVIDER_UNAVAILABLE'; end if;
end $$;
create function private.ai_search_material_rows(p_actor uuid,p_index uuid,p_vector extensions.vector,p_limit integer) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare i public.ai_content_indexes; result jsonb; begin
 perform private.ai_assert_material_search_enabled();
 if p_actor is distinct from auth.uid() and current_setting('role',true)<>'service_role' then raise exception 'FORBIDDEN'; end if;
 if p_limit not between 1 and 20 then raise exception 'INVALID_INPUT'; end if;
 select * into i from public.ai_content_indexes where id=p_index and active;
 if i.id is null then raise exception 'INDEX_NOT_READY'; end if;
 if not public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',i.course_id,'lessonIds','[]'::jsonb),'read') then raise exception 'FORBIDDEN'; end if;
 if extensions.vector_dims(p_vector)<>i.dimension or (p_vector operator(extensions.<#>) p_vector)>=0 then raise exception 'INVALID_INPUT'; end if;
 with authorized as materialized (
  select c.*,l.title,l.course_id from public.ai_content_chunks c join public.academy_lessons l on l.id=c.lesson_id
  where c.index_id=i.id and c.material_id is not null and private.ai_source_current(p_actor,jsonb_build_object('id',c.source_id,'lessonId',c.lesson_id,'lessonVersion',c.lesson_version,'materialId',c.material_id,'contentHash',c.source_hash))
 ), ranked as (select *,1-(embedding operator(extensions.<=>) p_vector) as similarity from authorized), per_lesson as (select distinct on(lesson_id) * from ranked where similarity>=0.2 order by lesson_id,similarity desc,chunk_key), chosen as (select * from per_lesson order by similarity desc,lesson_id limit p_limit)
 select coalesce(jsonb_agg(jsonb_build_object('lessonId',lesson_id,'courseId',course_id,'title',title,'reason',left(text,500),'sourceIds',jsonb_build_array(source_id),'url','/aula/'||lesson_id::text,'score',similarity) order by similarity desc,lesson_id),'[]'::jsonb) into result from chosen;
 return result;
end $$;
revoke all on function private.ai_assert_material_search_enabled() from public,anon;
grant execute on function private.ai_assert_material_search_enabled() to authenticated,service_role;
revoke all on function private.ai_search_material_rows(uuid,uuid,extensions.vector,integer) from public,anon;
grant execute on function private.ai_search_material_rows(uuid,uuid,extensions.vector,integer) to authenticated,service_role;
create function public.ai_search_material_content(p_index uuid,p_vector extensions.vector,p_limit integer default 10) returns jsonb language sql stable security invoker set search_path='' as $$ select private.ai_search_material_rows((select auth.uid()),p_index,p_vector,p_limit) $$;
revoke all on function public.ai_search_material_content(uuid,extensions.vector,integer) from public,anon;
grant execute on function public.ai_search_material_content(uuid,extensions.vector,integer) to authenticated;
create function public.ai_search_material_content_worker(p_actor uuid,p_index uuid,p_vector extensions.vector,p_limit integer default 10) returns jsonb language sql stable security invoker set search_path='' as $$ select private.ai_search_material_rows(p_actor,p_index,p_vector,p_limit) $$;
revoke all on function public.ai_search_material_content_worker(uuid,uuid,extensions.vector,integer) from public,anon,authenticated;
grant execute on function public.ai_search_material_content_worker(uuid,uuid,extensions.vector,integer) to service_role;
commit;