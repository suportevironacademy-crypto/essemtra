begin;
create function public.assessment_teacher_library(p_actor uuid,p_course uuid default null,p_lesson uuid default null,p_cursor uuid default null,p_limit integer default 20) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare ids uuid[]; next_cursor uuid; drafts jsonb; jobs jsonb;
begin
 if not exists(select 1 from public.user_roles where user_id=p_actor and role in ('professor','admin')) then raise exception 'FORBIDDEN'; end if;
 if p_limit not between 1 and 100 then raise exception 'INVALID_INPUT'; end if;
 select array_agg(id order by id) into ids from (select d.id from public.assessment_drafts d where private.assessment_teacher(p_actor,d.id) and (p_course is null or d.course_id=p_course) and (p_lesson is null or d.doc->'lessonIds' ? p_lesson::text) and (p_cursor is null or d.id>p_cursor) order by d.id limit p_limit+1) candidates;
 if cardinality(ids)>p_limit then next_cursor:=ids[p_limit]; ids:=ids[1:p_limit]; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'title',d.doc->'title','state',d.state,'revision',d.revision,'courseId',d.course_id,'classId',d.class_id,'lessonIds',d.doc->'lessonIds','publishedVersionId',v.id,'updatedAt',d.updated_at) order by d.id),'[]'::jsonb) into drafts from public.assessment_drafts d left join public.assessment_student_versions v on v.draft_id=d.id where d.id=any(coalesce(ids,'{}'::uuid[]));
 select coalesce(jsonb_agg(entry order by active desc,created_at desc),'[]'::jsonb) into jobs from (
  select jsonb_build_object('job',private.ai_job_view(j),'draftId',coalesce(g.draft_id,(p.payload->'baseDraft'->>'id')::uuid),'attemptId',(p.payload->>'attemptId')::uuid) entry,j.created_at,j.status in ('queued','running','retrying') active
  from public.ai_jobs j join private.ai_job_payloads p on p.job_id=j.id left join private.assessment_generation_results g on g.job_id=j.id
  where j.actor_id=p_actor and j.operation in ('generate_exam','generate_exercise','create_review','analyze_attempt','analyze_answers') and private.ai_job_access(p_actor,j.operation,j.scope)
  and (p_course is null or j.scope->>'courseId'=p_course::text) and (p_lesson is null or j.scope->'lessonIds' ? p_lesson::text)
  and (j.operation not in ('analyze_attempt','analyze_answers') or private.assessment_teacher_attempt(p_actor,(p.payload->>'attemptId')::uuid))
  order by active desc,j.created_at desc limit 20
 ) recent;
 return jsonb_build_object('drafts',drafts,'jobs',jobs,'nextCursor',next_cursor);
end $$;
revoke all on function public.assessment_teacher_library(uuid,uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.assessment_teacher_library(uuid,uuid,uuid,uuid,integer) to service_role;
create function public.assessment_teacher_attempts(p_actor uuid,p_version uuid,p_cursor uuid default null,p_limit integer default 20) returns jsonb language plpgsql security invoker set search_path='' as $$
declare draft uuid; ids uuid[]; next_cursor uuid; attempts jsonb;
begin
 select draft_id into draft from public.assessment_student_versions where id=p_version;
 if not private.assessment_teacher(p_actor,draft) then raise exception 'FORBIDDEN'; end if;
 if p_limit not between 1 and 100 then raise exception 'INVALID_INPUT'; end if;
 -- Expiry remains authoritative even if a previous durable dispatch failed.
 perform public.assessment_close_expired_batch(100);
 select array_agg(id order by id) into ids from (select id from public.assessment_attempts where version_id=p_version and (p_cursor is null or id>p_cursor) order by id limit p_limit+1) candidates;
 if cardinality(ids)>p_limit then next_cursor:=ids[p_limit]; ids:=ids[1:p_limit]; end if;
 if not private.assessment_teacher(p_actor,draft) then raise exception 'FORBIDDEN'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'versionId',a.version_id,'studentUserId',a.student_user_id,'studentName',coalesce(nullif(pr.display_name,''),'Nome não informado'),'seq',a.seq,'status',a.status,'answered',a.answered,'unanswered',a.unanswered,'finishedAt',a.finished_at,'released',a.current_review_id is not null,'releasedScore',(r.doc->>'score')::numeric) order by a.id),'[]'::jsonb) into attempts
 from public.assessment_attempts a left join public.profiles pr on pr.id=a.student_user_id left join public.assessment_grade_reviews r on r.id=a.current_review_id where a.id=any(coalesce(ids,'{}'::uuid[]));
 return jsonb_build_object('attempts',attempts,'nextCursor',next_cursor);
end $$;
revoke all on function public.assessment_teacher_attempts(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.assessment_teacher_attempts(uuid,uuid,uuid,integer) to service_role;
create function public.assessment_teacher_publication(p_actor uuid,p_draft uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$ begin
 if not private.assessment_teacher(p_actor,p_draft) then raise exception 'FORBIDDEN'; end if;
 return (select public_doc from public.assessment_student_versions where draft_id=p_draft);
end $$;
revoke all on function public.assessment_teacher_publication(uuid,uuid) from public,anon,authenticated;
grant execute on function public.assessment_teacher_publication(uuid,uuid) to service_role;
commit;
