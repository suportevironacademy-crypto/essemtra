-- Assessment authoring belongs to the admin. Keep the existing staff read policy,
-- student answer-key redaction, immutable published docs and attempt ownership.
DROP POLICY assessments_insert ON public.assessments;
DROP POLICY assessments_update ON public.assessments;
DROP POLICY assessments_delete ON public.assessments;
CREATE POLICY assessments_insert ON public.assessments FOR INSERT TO authenticated
 WITH CHECK(public.has_role((SELECT auth.uid()),'admin'));
CREATE POLICY assessments_update ON public.assessments FOR UPDATE TO authenticated
 USING(public.has_role((SELECT auth.uid()),'admin'))
 WITH CHECK(public.has_role((SELECT auth.uid()),'admin'));
CREATE POLICY assessments_delete ON public.assessments FOR DELETE TO authenticated
 USING(public.has_role((SELECT auth.uid()),'admin')
 AND coalesce(doc->>'published','false')<>'true'
 AND NOT EXISTS(SELECT 1 FROM public.attempts WHERE assessment_id=assessments.id));

-- Do not queue premature assessment notifications when an exercise is prepared
-- before class. The student dashboard discovers release after class is closed.
CREATE OR REPLACE FUNCTION private.notification_assigned(a public.assessments,uid uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(a.doc->>'published','false')='true'
 AND CASE WHEN nullif(a.doc->>'releaseRoomId','') IS NOT NULL THEN
   EXISTS(SELECT 1 FROM public.rooms r JOIN public.bookings b ON b.room_id=r.id
     WHERE r.id=a.doc->>'releaseRoomId' AND r.closed AND b.student_key=uid::text)
   AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=a.owner_id AND role='admin')
   AND CASE WHEN a.doc->'publication'->>'audience'='students'
     THEN coalesce(a.doc->'publication'->'studentIds','[]'::jsonb) ? uid::text
       OR EXISTS(SELECT 1 FROM public.students s WHERE s.owner_id=uid
         AND coalesce(a.doc->'publication'->'studentIds','[]'::jsonb) ? s.id)
     ELSE true END
 ELSE EXISTS(
   SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records c ON c.id=e.course_id
   WHERE e.student_id=uid AND e.status='active'
   AND (e.teacher_id=a.owner_id OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=a.owner_id AND role='admin'))
   AND CASE WHEN a.doc->'publication'->>'audience'='students'
   THEN coalesce(a.doc->'publication'->'studentIds','[]'::jsonb) ? uid::text
   ELSE c.data->>'lang'=coalesce(a.doc->'publication'->>'classLang',a.doc->>'lang')
   AND c.data->>'level'=coalesce(a.doc->'publication'->>'classLevel',a.doc->>'level') END)
 END
$$;
REVOKE ALL ON FUNCTION private.notification_assigned(public.assessments,uuid) FROM PUBLIC,anon,authenticated;
;
