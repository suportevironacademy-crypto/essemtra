-- The existing role lookup is invoker-scoped: use an admin-guarded private
-- lookup solely to validate the teacher selected for a classroom.
CREATE OR REPLACE FUNCTION private.schedule_teacher_valid(target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL
 AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role='admin')
 AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=target AND role IN ('professor','admin'))
$$;
REVOKE ALL ON FUNCTION private.schedule_teacher_valid(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.schedule_teacher_valid(uuid) TO authenticated,service_role;
-- The administrator distributes classroom schedules; teachers only run assigned classes.
DROP POLICY rooms_write ON public.rooms;
CREATE POLICY rooms_write ON public.rooms FOR ALL TO authenticated
 USING (public.has_role((select auth.uid()),'admin'))
 WITH CHECK (public.has_role((select auth.uid()),'admin'));
CREATE OR REPLACE FUNCTION public.save_academy_room(room_doc jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE rid text:=room_doc->>'id'; cap integer:=(room_doc->>'capacity')::integer;
 cid uuid:=nullif(room_doc->>'courseId','')::uuid; lid uuid:=nullif(room_doc->>'lessonId','')::uuid; owner uuid; previous public.rooms; starts timestamptz; duration integer:=coalesce((room_doc->>'durationMinutes')::integer,60);
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Acesso não permitido'; END IF;
 SELECT * INTO previous FROM public.rooms WHERE id=rid FOR UPDATE;
 IF length(rid) NOT BETWEEN 1 AND 40 OR cap NOT BETWEEN 1 AND 20 OR duration NOT BETWEEN 15 AND 240 THEN RAISE EXCEPTION 'Dados inválidos'; END IF;
 IF previous.id IS NOT NULL AND previous.owner_id<>auth.uid() AND NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Acesso não permitido'; END IF;
 owner:=coalesce(previous.owner_id,auth.uid());
 IF nullif(room_doc->>'teacherId','') IS NOT NULL THEN
  IF NOT public.has_role(auth.uid(),'admin') AND (room_doc->>'teacherId')::uuid<>auth.uid() THEN RAISE EXCEPTION 'Professor inválido'; END IF;
  owner:=(room_doc->>'teacherId')::uuid;
 END IF;
 IF NOT private.schedule_teacher_valid(owner) THEN RAISE EXCEPTION 'Professor inválido'; END IF;
 IF previous.id IS NOT NULL AND owner IS DISTINCT FROM previous.owner_id AND EXISTS(SELECT 1 FROM public.bookings WHERE room_id=rid) THEN RAISE EXCEPTION 'Não troque o professor de uma sala com reservas'; END IF;

 IF NOT(room_doc ? 'courseId') THEN cid:=previous.course_id; END IF;
 IF NOT(room_doc ? 'lessonId') THEN lid:=previous.lesson_id; END IF;
 IF EXISTS(SELECT 1 FROM public.academy_live_sessions WHERE room_id=rid) AND (cid IS DISTINCT FROM previous.course_id OR lid IS DISTINCT FROM previous.lesson_id OR owner IS DISTINCT FROM previous.owner_id) THEN RAISE EXCEPTION 'Mantenha o curso, a aula e o professor da transmissão existente'; END IF;
 IF cid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.academy_records c WHERE c.id=cid AND c.kind='courses' AND c.published AND c.owner_id=owner AND c.data->>'lang'=room_doc->>'lang' AND c.data->>'level'=room_doc->>'level') THEN RAISE EXCEPTION 'Selecione um curso publicado do professor, com o mesmo idioma e nível'; END IF;
 IF lid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.academy_records l WHERE l.id=lid AND l.kind='lessons' AND l.published AND l.owner_id=owner AND l.data->>'courseId'=cid::text) THEN RAISE EXCEPTION 'Selecione uma aula publicada deste curso'; END IF;
 IF previous.seats>cap THEN RAISE EXCEPTION 'Capacidade menor que as reservas existentes'; END IF;
 starts:=private.notification_room_start(room_doc->>'date',room_doc->>'time');
 IF starts IS NULL THEN RAISE EXCEPTION 'Informe data e horário válidos'; END IF;
 IF cid IS NULL THEN RAISE EXCEPTION 'Selecione um curso publicado do professor'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(owner::text,0));
 IF EXISTS(SELECT 1 FROM public.rooms other WHERE other.owner_id=owner AND other.id<>rid AND NOT other.closed
   AND private.notification_room_start(other.date_label,other.time) IS NOT NULL
   AND tstzrange(private.notification_room_start(other.date_label,other.time),private.notification_room_start(other.date_label,other.time)+other.duration_minutes*interval '1 minute','[)')
     && tstzrange(starts,starts+duration*interval '1 minute','[)')) THEN
   RAISE EXCEPTION 'Este professor já possui uma aula nesse horário. Escolha outro horário.';
 END IF;
 IF previous.id IS NOT NULL AND EXISTS(SELECT 1 FROM public.academy_live_sessions WHERE room_id=rid AND status<>'scheduled')
 AND (starts IS DISTINCT FROM private.notification_room_start(previous.date_label,previous.time) OR duration IS DISTINCT FROM previous.duration_minutes)
 THEN RAISE EXCEPTION 'Preserve o horário da aula iniciada ou encerrada. Cadastre um novo horário.'; END IF;
 IF coalesce((room_doc->>'live')::boolean,false) AND (coalesce((room_doc->>'closed')::boolean,false) OR starts+duration*interval '1 minute'<=now()) THEN RAISE EXCEPTION 'Uma sala fechada ou encerrada não pode ficar ao vivo'; END IF;
 INSERT INTO public.rooms(id,owner_id,lang,level,theme,descr,prof,date_label,time,capacity,seats,live,custom,closed,duration_minutes,teacher_photo_url,teacher_level,course_id,lesson_id)
 VALUES(rid,owner,room_doc->>'lang',room_doc->>'level',room_doc->>'theme',room_doc->>'desc',
 (SELECT display_name FROM public.profiles WHERE id=owner),room_doc->>'date',room_doc->>'time',cap,0,coalesce((room_doc->>'live')::boolean,false),true,
 coalesce((room_doc->>'closed')::boolean,false),duration,coalesce(room_doc->>'teacherPhoto',''),left(coalesce(room_doc->>'teacherLevel',''),80),cid,lid)
 ON CONFLICT(id) DO UPDATE SET owner_id=EXCLUDED.owner_id,prof=EXCLUDED.prof,lang=EXCLUDED.lang,level=EXCLUDED.level,theme=EXCLUDED.theme,descr=EXCLUDED.descr,date_label=EXCLUDED.date_label,time=EXCLUDED.time,capacity=EXCLUDED.capacity,live=EXCLUDED.live,closed=EXCLUDED.closed,duration_minutes=EXCLUDED.duration_minutes,teacher_photo_url=EXCLUDED.teacher_photo_url,teacher_level=EXCLUDED.teacher_level,course_id=EXCLUDED.course_id,lesson_id=EXCLUDED.lesson_id;
 IF coalesce(room_doc->>'meetingUrl','')<>'' THEN
  INSERT INTO public.academy_meetings(room_id,url) VALUES(rid,room_doc->>'meetingUrl') ON CONFLICT(room_id) DO UPDATE SET url=EXCLUDED.url;
 ELSE DELETE FROM public.academy_meetings WHERE room_id=rid; END IF;
END $function$;
CREATE OR REPLACE FUNCTION private.validate_enrollment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE teacher uuid;
BEGIN
 SELECT owner_id INTO teacher FROM public.academy_records WHERE id=NEW.course_id AND kind='courses';
 IF teacher IS NULL THEN RAISE EXCEPTION 'Confira o curso da matrícula'; END IF;
 NEW.teacher_id:=teacher;
 IF (TG_OP='INSERT' OR NEW.student_id IS DISTINCT FROM OLD.student_id OR NEW.course_id IS DISTINCT FROM OLD.course_id)
 AND (public.has_role(NEW.student_id,'professor') OR public.has_role(NEW.student_id,'admin'))
 THEN RAISE EXCEPTION 'Selecione uma conta individual de aluno'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=NEW.student_id AND role='aluno') OR
 NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=NEW.teacher_id AND role IN ('professor','admin')) OR
 NOT EXISTS(SELECT 1 FROM public.academy_records WHERE id=NEW.course_id AND kind='courses') THEN RAISE EXCEPTION 'Confira aluno, professor e curso da matrícula'; END IF;
 RETURN NEW;
END $function$;
UPDATE public.academy_enrollments e SET teacher_id=c.owner_id
FROM public.academy_records c
WHERE c.id=e.course_id AND c.kind='courses' AND e.teacher_id IS DISTINCT FROM c.owner_id
AND (public.has_role(c.owner_id,'professor') OR public.has_role(c.owner_id,'admin'));
