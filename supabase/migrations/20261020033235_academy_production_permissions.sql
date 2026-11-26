-- Additive production schema. Existing rows and account IDs are preserved.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE TABLE public.academy_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('courses','lessons','materials','languages','levels','plans','payments','contracts','certificates')),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  data jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(data) = 'object'),
  owner_id uuid NOT NULL REFERENCES public.profiles(id),
  student_id uuid REFERENCES public.profiles(id),
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX academy_records_kind_idx ON public.academy_records(kind);
CREATE INDEX academy_records_student_idx ON public.academy_records(student_id);
CREATE TRIGGER academy_records_updated BEFORE UPDATE ON public.academy_records FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TABLE public.academy_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.profiles(id),
  teacher_id uuid NOT NULL REFERENCES public.profiles(id),
  course_id uuid NOT NULL REFERENCES public.academy_records(id),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(student_id,course_id)
);
CREATE INDEX academy_enrollments_teacher_idx ON public.academy_enrollments(teacher_id);
CREATE TABLE public.academy_progress (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lesson_id uuid NOT NULL REFERENCES public.academy_records(id),
  completed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,lesson_id)
);
CREATE TABLE public.academy_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES public.profiles(id),
  recipient_id uuid NOT NULL REFERENCES public.profiles(id),
  content text NOT NULL CHECK(length(trim(content)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(sender_id <> recipient_id)
);
CREATE INDEX academy_messages_thread_idx ON public.academy_messages(sender_id,recipient_id,created_at);

-- This internal helper sees membership rows but cannot choose an acting user.
CREATE FUNCTION private.can_message(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND target <> auth.uid() AND (
    EXISTS(SELECT 1 FROM public.user_roles WHERE user_id IN (auth.uid(),target) AND role='admin')
    OR EXISTS(SELECT 1 FROM public.academy_enrollments WHERE status='active' AND
      ((student_id=auth.uid() AND teacher_id=target) OR (teacher_id=auth.uid() AND student_id=target)))
  )
$$;
REVOKE ALL ON FUNCTION private.can_message(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_message(uuid) TO authenticated, service_role;

ALTER TABLE public.academy_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_messages ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.academy_records,public.academy_enrollments TO authenticated;
GRANT SELECT,INSERT,DELETE ON public.academy_progress TO authenticated;
GRANT SELECT,INSERT ON public.academy_messages TO authenticated;
GRANT ALL ON public.academy_records,public.academy_enrollments,public.academy_progress,public.academy_messages TO service_role;
CREATE POLICY records_read ON public.academy_records FOR SELECT TO authenticated USING (
  public.has_role(auth.uid(),'admin') OR owner_id=auth.uid() OR
  (kind IN ('payments','contracts','certificates') AND student_id=auth.uid()) OR
  (published AND (kind IN ('courses','languages','levels','plans') OR
    (kind IN ('lessons','materials') AND EXISTS(SELECT 1 FROM public.academy_enrollments e
      WHERE e.course_id::text=data->>'courseId' AND e.status='active' AND (e.student_id=auth.uid() OR e.teacher_id=auth.uid())))))
);
CREATE POLICY records_insert ON public.academy_records FOR INSERT TO authenticated WITH CHECK (
 public.has_role(auth.uid(),'admin') OR (owner_id=auth.uid() AND public.has_role(auth.uid(),'professor') AND kind IN ('courses','lessons','materials') AND student_id IS NULL)
);
CREATE POLICY records_update ON public.academy_records FOR UPDATE TO authenticated
 USING(public.has_role(auth.uid(),'admin') OR (owner_id=auth.uid() AND public.has_role(auth.uid(),'professor') AND kind IN ('courses','lessons','materials')))
 WITH CHECK(public.has_role(auth.uid(),'admin') OR (owner_id=auth.uid() AND public.has_role(auth.uid(),'professor') AND kind IN ('courses','lessons','materials') AND student_id IS NULL));
CREATE POLICY records_delete ON public.academy_records FOR DELETE TO authenticated USING (
 public.has_role(auth.uid(),'admin') OR (owner_id=auth.uid() AND public.has_role(auth.uid(),'professor') AND kind IN ('courses','lessons','materials'))
);
CREATE POLICY enrollments_read ON public.academy_enrollments FOR SELECT TO authenticated
 USING(student_id=auth.uid() OR teacher_id=auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE POLICY enrollments_manage ON public.academy_enrollments FOR ALL TO authenticated
 USING(public.has_role(auth.uid(),'admin')) WITH CHECK(public.has_role(auth.uid(),'admin'));
CREATE POLICY progress_read ON public.academy_progress FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.has_role(auth.uid(),'admin') OR EXISTS(
 SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records r ON r.id=academy_progress.lesson_id
 WHERE e.student_id=academy_progress.user_id AND e.teacher_id=auth.uid() AND e.course_id::text=r.data->>'courseId'));
CREATE POLICY progress_insert ON public.academy_progress FOR INSERT TO authenticated WITH CHECK(user_id=auth.uid() AND EXISTS(
 SELECT 1 FROM public.academy_records r JOIN public.academy_enrollments e ON e.course_id::text=r.data->>'courseId'
 WHERE r.id=lesson_id AND r.kind='lessons' AND r.published AND e.student_id=auth.uid() AND e.status='active'));
CREATE POLICY progress_delete ON public.academy_progress FOR DELETE TO authenticated USING(user_id=auth.uid());
CREATE POLICY messages_read ON public.academy_messages FOR SELECT TO authenticated USING(sender_id=auth.uid() OR recipient_id=auth.uid());
CREATE POLICY messages_insert ON public.academy_messages FOR INSERT TO authenticated
 WITH CHECK(sender_id=auth.uid() AND private.can_message(recipient_id));

DROP POLICY profiles_read ON public.profiles;
CREATE POLICY profiles_read ON public.profiles FOR SELECT TO authenticated USING(id=auth.uid() OR public.has_role(auth.uid(),'admin') OR private.can_message(id));
DROP POLICY students_private ON public.students;
CREATE POLICY students_private ON public.students FOR SELECT TO authenticated USING(owner_id=auth.uid() OR public.has_role(auth.uid(),'admin') OR EXISTS(
 SELECT 1 FROM public.academy_enrollments e WHERE e.student_id=students.owner_id AND e.teacher_id=auth.uid()));

-- Student-facing assessment documents must pass through server redaction;
-- direct database reads must never expose the answer key to a student.
DROP POLICY assessments_read ON public.assessments;
DROP POLICY assessments_write ON public.assessments;
CREATE POLICY assessments_read ON public.assessments FOR SELECT TO authenticated
 USING(public.has_role(auth.uid(),'admin') OR (owner_id=auth.uid() AND public.has_role(auth.uid(),'professor')));
CREATE POLICY assessments_insert ON public.assessments FOR INSERT TO authenticated WITH CHECK(
 public.has_role(auth.uid(),'admin') OR (owner_id=auth.uid() AND public.has_role(auth.uid(),'professor')));
CREATE POLICY assessments_update ON public.assessments FOR UPDATE TO authenticated
 USING(public.has_role(auth.uid(),'admin') OR (owner_id=auth.uid() AND public.has_role(auth.uid(),'professor')))
 WITH CHECK(public.has_role(auth.uid(),'admin') OR (owner_id=auth.uid() AND public.has_role(auth.uid(),'professor')));
CREATE POLICY assessments_delete ON public.assessments FOR DELETE TO authenticated USING(
 (public.has_role(auth.uid(),'admin') OR (owner_id=auth.uid() AND public.has_role(auth.uid(),'professor')))
 AND coalesce(doc->>'published','false') <> 'true' AND NOT EXISTS(SELECT 1 FROM public.attempts WHERE assessment_id=assessments.id));
CREATE FUNCTION private.protect_published_assessment() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF OLD.doc->>'published'='true' AND NEW.doc IS DISTINCT FROM OLD.doc THEN RAISE EXCEPTION 'Crie uma revisão em rascunho para editar esta avaliação publicada'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.protect_published_assessment() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER protect_published_assessment BEFORE UPDATE ON public.assessments FOR EACH ROW EXECUTE FUNCTION private.protect_published_assessment();

DROP POLICY "Catalogo publico de salas" ON public.rooms;
REVOKE SELECT ON public.rooms FROM anon;
CREATE POLICY rooms_read ON public.rooms FOR SELECT TO authenticated USING(owner_id=auth.uid() OR public.has_role(auth.uid(),'admin') OR EXISTS(
 SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records c ON c.id=e.course_id
 WHERE e.student_id=auth.uid() AND e.status='active' AND c.data->>'lang'=rooms.lang AND c.data->>'level'=rooms.level));

GRANT DELETE ON public.bookings TO authenticated;
CREATE POLICY bookings_cancel ON public.bookings FOR DELETE TO authenticated USING(student_key=auth.uid()::text);
CREATE FUNCTION private.release_room_seat() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN UPDATE public.rooms SET seats=greatest(0,seats-1) WHERE id=OLD.room_id; RETURN OLD; END $$;
REVOKE ALL ON FUNCTION private.release_room_seat() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER release_room_seat AFTER DELETE ON public.bookings FOR EACH ROW EXECUTE FUNCTION private.release_room_seat();

-- Accounts become real student records, instead of using the sample 'joao'.
CREATE FUNCTION private.sync_student_profile() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO public.students(id,owner_id,name,course,level) VALUES(NEW.id::text,NEW.id,NEW.display_name,'','')
 ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.sync_student_profile() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER sync_student_profile AFTER INSERT OR UPDATE OF display_name ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.sync_student_profile();
INSERT INTO public.students(id,owner_id,name,course,level) SELECT id::text,id,display_name,'','' FROM public.profiles ON CONFLICT(id) DO NOTHING;

DROP POLICY bookings_create ON public.bookings;
CREATE POLICY bookings_create ON public.bookings FOR INSERT TO authenticated WITH CHECK(
 student_key=auth.uid()::text AND EXISTS(SELECT 1 FROM public.rooms WHERE id=bookings.room_id));
CREATE FUNCTION public.set_academy_role(acting_user uuid,target_user uuid,new_role public.app_role) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(1379224201);
 IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=acting_user AND role='admin') THEN RAISE EXCEPTION 'Acesso não permitido'; END IF;
 IF new_role<>'admin' AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=target_user AND role='admin') AND (SELECT count(*) FROM public.user_roles WHERE role='admin')<=1 THEN RAISE EXCEPTION 'Mantenha pelo menos um administrador'; END IF;
 DELETE FROM public.user_roles WHERE user_id=target_user AND role IN ('admin','professor');
 INSERT INTO public.user_roles(user_id,role) VALUES(target_user,'aluno') ON CONFLICT DO NOTHING;
 IF new_role<>'aluno' THEN INSERT INTO public.user_roles(user_id,role) VALUES(target_user,new_role) ON CONFLICT DO NOTHING; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_academy_role(uuid,uuid,public.app_role) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.set_academy_role(uuid,uuid,public.app_role) TO service_role;

CREATE TABLE public.academy_meetings (
 room_id text PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE,
 url text NOT NULL CHECK(url LIKE 'https://%' AND length(url)<=2000)
);
ALTER TABLE public.academy_meetings ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.academy_meetings TO authenticated;
GRANT ALL ON public.academy_meetings TO service_role;
CREATE POLICY meetings_read ON public.academy_meetings FOR SELECT TO authenticated USING(
 public.has_role(auth.uid(),'admin') OR EXISTS(SELECT 1 FROM public.rooms WHERE id=room_id AND owner_id=auth.uid())
 OR EXISTS(SELECT 1 FROM public.bookings WHERE bookings.room_id=academy_meetings.room_id AND student_key=auth.uid()::text));
CREATE POLICY meetings_write ON public.academy_meetings FOR ALL TO authenticated
 USING(public.has_role(auth.uid(),'admin') OR EXISTS(SELECT 1 FROM public.rooms WHERE id=room_id AND owner_id=auth.uid() AND public.has_role(auth.uid(),'professor')))
 WITH CHECK(public.has_role(auth.uid(),'admin') OR EXISTS(SELECT 1 FROM public.rooms WHERE id=room_id AND owner_id=auth.uid() AND public.has_role(auth.uid(),'professor')));
CREATE FUNCTION public.save_academy_room(room_doc jsonb) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE selected_room_id text := room_doc->>'id'; cap integer := (room_doc->>'capacity')::integer;
BEGIN
 IF auth.uid() IS NULL OR NOT (public.has_role(auth.uid(),'professor') OR public.has_role(auth.uid(),'admin')) THEN RAISE EXCEPTION 'Acesso não permitido'; END IF;
 IF length(selected_room_id) NOT BETWEEN 1 AND 40 OR cap NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Dados inválidos'; END IF;
 IF EXISTS(SELECT 1 FROM public.rooms WHERE id=selected_room_id AND seats>cap) THEN RAISE EXCEPTION 'Capacidade menor que as reservas existentes'; END IF;
 INSERT INTO public.rooms(id,owner_id,lang,level,theme,descr,prof,date_label,time,capacity,seats,live,custom)
 VALUES(selected_room_id,auth.uid(),room_doc->>'lang',room_doc->>'level',room_doc->>'theme',room_doc->>'desc',
 (SELECT display_name FROM public.profiles WHERE id=auth.uid()),room_doc->>'date',room_doc->>'time',cap,0,coalesce((room_doc->>'live')::boolean,false),true)
 ON CONFLICT(id) DO UPDATE SET lang=EXCLUDED.lang,level=EXCLUDED.level,theme=EXCLUDED.theme,descr=EXCLUDED.descr,date_label=EXCLUDED.date_label,time=EXCLUDED.time,capacity=EXCLUDED.capacity,live=EXCLUDED.live;
 IF coalesce(room_doc->>'meetingUrl','')<>'' THEN
  INSERT INTO public.academy_meetings(room_id,url) VALUES(selected_room_id,room_doc->>'meetingUrl') ON CONFLICT(room_id) DO UPDATE SET url=EXCLUDED.url;
 ELSE DELETE FROM public.academy_meetings WHERE academy_meetings.room_id=selected_room_id; END IF;
END $$;
REVOKE ALL ON FUNCTION public.save_academy_room(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_academy_room(jsonb) TO authenticated,service_role;

-- Validate the parent course without recursive RLS lookups on academy_records.
CREATE FUNCTION private.can_author_record(record_kind text,record_owner uuid,record_data jsonb,record_student uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND (
  EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role='admin') OR
  (record_owner=auth.uid() AND record_student IS NULL AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role='professor') AND
   (record_kind='courses' OR (record_kind IN ('lessons','materials') AND EXISTS(SELECT 1 FROM public.academy_records c WHERE c.id::text=record_data->>'courseId' AND c.kind='courses' AND c.owner_id=auth.uid()))))
 )
$$;
REVOKE ALL ON FUNCTION private.can_author_record(text,uuid,jsonb,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.can_author_record(text,uuid,jsonb,uuid) TO authenticated,service_role;
DROP POLICY records_insert ON public.academy_records;
DROP POLICY records_update ON public.academy_records;
CREATE POLICY records_insert ON public.academy_records FOR INSERT TO authenticated
 WITH CHECK(private.can_author_record(kind,owner_id,data,student_id));
CREATE POLICY records_update ON public.academy_records FOR UPDATE TO authenticated
 USING(public.has_role(auth.uid(),'admin') OR (owner_id=auth.uid() AND public.has_role(auth.uid(),'professor') AND kind IN ('courses','lessons','materials')))
 WITH CHECK(private.can_author_record(kind,owner_id,data,student_id));

-- Content links remain valid even when called directly through the Data API.
ALTER TABLE public.academy_records ADD COLUMN course_id uuid GENERATED ALWAYS AS
 (CASE WHEN kind IN ('lessons','materials','certificates') THEN (data->>'courseId')::uuid ELSE NULL END) STORED;
ALTER TABLE public.academy_records ADD CONSTRAINT academy_record_course_fk FOREIGN KEY(course_id) REFERENCES public.academy_records(id);
ALTER TABLE public.academy_records ADD CONSTRAINT academy_record_course_required CHECK(kind NOT IN ('lessons','materials','certificates') OR (course_id IS NOT NULL AND course_id<>id));
CREATE FUNCTION private.validate_record_course() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.kind<>NEW.kind THEN RAISE EXCEPTION 'O tipo do registro não pode ser alterado'; END IF;
 IF NEW.kind IN ('lessons','materials','certificates') AND NOT EXISTS(SELECT 1 FROM public.academy_records WHERE id::text=NEW.data->>'courseId' AND kind='courses') THEN RAISE EXCEPTION 'Curso inválido'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.validate_record_course() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER validate_record_course BEFORE INSERT OR UPDATE ON public.academy_records FOR EACH ROW EXECUTE FUNCTION private.validate_record_course();
CREATE FUNCTION private.validate_enrollment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=NEW.student_id AND role='aluno') OR
 NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=NEW.teacher_id AND role IN ('professor','admin')) OR
 NOT EXISTS(SELECT 1 FROM public.academy_records WHERE id=NEW.course_id AND kind='courses') THEN RAISE EXCEPTION 'Confira aluno, professor e curso da matrícula'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.validate_enrollment() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER validate_enrollment BEFORE INSERT OR UPDATE ON public.academy_enrollments FOR EACH ROW EXECUTE FUNCTION private.validate_enrollment();
;
