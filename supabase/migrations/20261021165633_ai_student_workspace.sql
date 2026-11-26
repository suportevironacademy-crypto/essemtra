begin;
create function public.assessment_student_library(p_actor uuid,p_course uuid default null,p_lesson uuid default null,p_version uuid default null,p_cursor uuid default null,p_limit integer default 20) returns jsonb language plpgsql security invoker set search_path='' as $$
declare page jsonb; next_id uuid; released_count integer; average_score numeric;
begin
 if p_limit not between 1 and 100 then raise exception 'INVALID_INPUT'; end if;
 -- Authority is checked before exposing even scheduled activity metadata.
 with eligible as materialized (
  select v.id,v.public_doc from public.assessment_student_versions v
  join public.assessment_recipients r on r.version_id=v.id and r.student_user_id=p_actor
  where v.draft_id is not null and v.active and (p_course is null or v.course_id=p_course)
  and (p_lesson is null or v.public_doc->'lessonIds' ? p_lesson::text) and (p_version is null or v.id=p_version)
  and public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',v.course_id,'classId',v.class_id,'lessonIds',v.public_doc->'lessonIds'),'read')
 ), bounded as (select * from eligible where p_cursor is null or id>p_cursor order by id limit p_limit+1),
 selected as (select * from bounded order by id limit p_limit)
 select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'title',v.public_doc->>'title','kind',v.public_doc->>'kind','courseId',v.public_doc->>'courseId','lessonIds',v.public_doc->'lessonIds','rules',v.public_doc->'rules','audience',v.public_doc->'audience','available',private.assessment_version_access(p_actor,v.id),
 'attemptCount',(select count(*) from public.assessment_attempts where student_user_id=p_actor and version_id=v.id),
 'attempts',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'seq',a.seq,'status',a.status,'finishedAt',a.finished_at,'releasedScore',r.doc->'score') order by a.seq) from public.assessment_attempts a left join public.assessment_grade_reviews r on r.id=a.current_review_id and r.attempt_id=a.id where a.student_user_id=p_actor and a.version_id=v.id),'[]'::jsonb)) order by v.id),'[]'::jsonb),
 case when (select count(*) from bounded)>p_limit then (select id from selected order by id desc limit 1) end
 into page,next_id from selected v;
 -- Latest human release per activity; active/unreviewed attempts never contribute.
 select count(*),avg((latest.doc->>'normalizedScore')::numeric) into released_count,average_score from (
  select distinct on(a.version_id) r.doc from public.assessment_attempts a join public.assessment_grade_reviews r on r.id=a.current_review_id and r.attempt_id=a.id
  join public.assessment_student_versions v on v.id=a.version_id join public.assessment_recipients recipient on recipient.version_id=v.id and recipient.student_user_id=p_actor
  where a.student_user_id=p_actor and v.active and (p_course is null or v.course_id=p_course) and (p_lesson is null or v.public_doc->'lessonIds' ? p_lesson::text) and (p_version is null or v.id=p_version)
  and public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',v.course_id,'classId',v.class_id,'lessonIds',v.public_doc->'lessonIds'),'read')
  order by a.version_id,a.seq desc
 ) latest;
 return jsonb_build_object('activities',page,'nextCursor',next_id,'serverNow',clock_timestamp(),'progress',jsonb_build_object('releasedCount',released_count,'averageNormalized',average_score));
end $$;
revoke all on function public.assessment_student_library(uuid,uuid,uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.assessment_student_library(uuid,uuid,uuid,uuid,uuid,integer) to service_role;
commit;
