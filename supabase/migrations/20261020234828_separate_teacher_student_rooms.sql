-- Keep class content tied to the enrollment's teacher or the course owner.
-- The private boolean helper avoids recursively invoking records_read while
-- looking up a course. It can only answer for the authenticated caller.
CREATE OR REPLACE FUNCTION private.can_read_academic_content(course_key text, content_owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS(
  SELECT 1 FROM public.academy_enrollments e
  JOIN public.academy_records c ON c.id=e.course_id AND c.kind='courses'
  WHERE e.course_id::text=course_key AND e.status='active'
   AND (e.student_id=auth.uid() OR e.teacher_id=auth.uid())
   AND (content_owner=e.teacher_id OR content_owner=c.owner_id)
 )
$$;
REVOKE ALL ON FUNCTION private.can_read_academic_content(text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.can_read_academic_content(text,uuid) TO authenticated,service_role;
DROP POLICY records_read ON public.academy_records;
CREATE POLICY records_read ON public.academy_records FOR SELECT TO authenticated USING(
 public.has_role(auth.uid(),'admin') OR owner_id=auth.uid()
 OR (kind IN ('payments','contracts','certificates') AND student_id=auth.uid())
 OR (published AND (kind IN ('courses','languages','levels','plans')
  OR (kind IN ('lessons','materials') AND private.can_read_academic_content(data->>'courseId',owner_id))))
);
DROP POLICY rooms_read ON public.rooms;
CREATE POLICY rooms_read ON public.rooms FOR SELECT TO authenticated USING(
 owner_id=auth.uid() OR public.has_role(auth.uid(),'admin') OR EXISTS(
  SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records c ON c.id=e.course_id
  WHERE e.student_id=auth.uid() AND e.status='active' AND e.teacher_id=rooms.owner_id
   AND c.data->>'lang'=rooms.lang AND c.data->>'level'=rooms.level
 )
);
DROP POLICY meetings_read ON public.academy_meetings;
CREATE POLICY meetings_read ON public.academy_meetings FOR SELECT TO authenticated USING(
 public.has_role(auth.uid(),'admin') OR EXISTS(
  SELECT 1 FROM public.rooms r WHERE r.id=academy_meetings.room_id AND (
   r.owner_id=auth.uid() OR EXISTS(
    SELECT 1 FROM public.bookings b WHERE b.room_id=r.id AND b.student_key=auth.uid()::text
   )
  )
 )
);
CREATE UNIQUE INDEX IF NOT EXISTS one_academy_admin ON public.user_roles(role) WHERE role='admin';
CREATE OR REPLACE FUNCTION public.set_academy_role(acting_user uuid,target_user uuid,new_role public.app_role)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(1379224201);
 IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=acting_user AND role='admin') THEN RAISE EXCEPTION 'Acesso não permitido'; END IF;
 IF new_role='admin' AND EXISTS(SELECT 1 FROM public.user_roles WHERE role='admin' AND user_id<>target_user) THEN RAISE EXCEPTION 'A plataforma possui um único administrador'; END IF;
 IF new_role<>'admin' AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=target_user AND role='admin') THEN RAISE EXCEPTION 'Mantenha o administrador da plataforma'; END IF;
 DELETE FROM public.user_roles WHERE user_id=target_user AND role IN ('admin','professor');
 INSERT INTO public.user_roles(user_id,role) VALUES(target_user,'aluno') ON CONFLICT DO NOTHING;
 IF new_role<>'aluno' THEN INSERT INTO public.user_roles(user_id,role) VALUES(target_user,new_role) ON CONFLICT DO NOTHING; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_academy_role(uuid,uuid,public.app_role) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.set_academy_role(uuid,uuid,public.app_role) TO service_role;
