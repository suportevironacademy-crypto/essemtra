-- Additive metadata; existing rooms and reservations are preserved.
ALTER TABLE public.rooms ADD COLUMN closed boolean NOT NULL DEFAULT false,
 ADD COLUMN duration_minutes integer NOT NULL DEFAULT 60 CHECK(duration_minutes BETWEEN 15 AND 240),
 ADD COLUMN teacher_photo_url text NOT NULL DEFAULT '' CHECK(teacher_photo_url='' OR teacher_photo_url LIKE 'https://%'),
 ADD COLUMN teacher_level text NOT NULL DEFAULT '';
CREATE OR REPLACE FUNCTION public.save_academy_room(room_doc jsonb) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE rid text:=room_doc->>'id'; cap integer:=(room_doc->>'capacity')::integer;
 owner uuid; previous public.rooms; starts timestamptz; duration integer:=coalesce((room_doc->>'durationMinutes')::integer,60);
BEGIN
 IF auth.uid() IS NULL OR NOT(public.has_role(auth.uid(),'professor') OR public.has_role(auth.uid(),'admin')) THEN RAISE EXCEPTION 'Acesso não permitido'; END IF;
 SELECT * INTO previous FROM public.rooms WHERE id=rid FOR UPDATE;
 IF length(rid) NOT BETWEEN 1 AND 40 OR cap NOT BETWEEN 1 AND 20 OR duration NOT BETWEEN 15 AND 240 THEN RAISE EXCEPTION 'Dados inválidos'; END IF;
 IF previous.id IS NOT NULL AND previous.owner_id<>auth.uid() AND NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Acesso não permitido'; END IF;
 owner:=coalesce(previous.owner_id,auth.uid());
 IF nullif(room_doc->>'teacherId','') IS NOT NULL THEN
  IF NOT public.has_role(auth.uid(),'admin') AND (room_doc->>'teacherId')::uuid<>auth.uid() THEN RAISE EXCEPTION 'Professor inválido'; END IF;
  owner:=(room_doc->>'teacherId')::uuid;
 END IF;
 IF NOT(public.has_role(owner,'professor') OR public.has_role(owner,'admin')) THEN RAISE EXCEPTION 'Professor inválido'; END IF;
 IF previous.id IS NOT NULL AND owner IS DISTINCT FROM previous.owner_id AND EXISTS(SELECT 1 FROM public.bookings WHERE room_id=rid) THEN RAISE EXCEPTION 'Não troque o professor de uma sala com reservas'; END IF;
 IF previous.seats>cap THEN RAISE EXCEPTION 'Capacidade menor que as reservas existentes'; END IF;
 starts:=private.notification_room_start(room_doc->>'date',room_doc->>'time');
 IF starts IS NULL THEN RAISE EXCEPTION 'Informe data e horário válidos'; END IF;
 IF coalesce((room_doc->>'live')::boolean,false) AND (coalesce((room_doc->>'closed')::boolean,false) OR starts+duration*interval '1 minute'<=now()) THEN RAISE EXCEPTION 'Uma sala fechada ou encerrada não pode ficar ao vivo'; END IF;
 INSERT INTO public.rooms(id,owner_id,lang,level,theme,descr,prof,date_label,time,capacity,seats,live,custom,closed,duration_minutes,teacher_photo_url,teacher_level)
 VALUES(rid,owner,room_doc->>'lang',room_doc->>'level',room_doc->>'theme',room_doc->>'desc',
 (SELECT display_name FROM public.profiles WHERE id=owner),room_doc->>'date',room_doc->>'time',cap,0,coalesce((room_doc->>'live')::boolean,false),true,
 coalesce((room_doc->>'closed')::boolean,false),duration,coalesce(room_doc->>'teacherPhoto',''),left(coalesce(room_doc->>'teacherLevel',''),80))
 ON CONFLICT(id) DO UPDATE SET owner_id=EXCLUDED.owner_id,prof=EXCLUDED.prof,lang=EXCLUDED.lang,level=EXCLUDED.level,theme=EXCLUDED.theme,descr=EXCLUDED.descr,date_label=EXCLUDED.date_label,time=EXCLUDED.time,capacity=EXCLUDED.capacity,live=EXCLUDED.live,closed=EXCLUDED.closed,duration_minutes=EXCLUDED.duration_minutes,teacher_photo_url=EXCLUDED.teacher_photo_url,teacher_level=EXCLUDED.teacher_level;
 IF coalesce(room_doc->>'meetingUrl','')<>'' THEN
  INSERT INTO public.academy_meetings(room_id,url) VALUES(rid,room_doc->>'meetingUrl') ON CONFLICT(room_id) DO UPDATE SET url=EXCLUDED.url;
 ELSE DELETE FROM public.academy_meetings WHERE room_id=rid; END IF;
END $$;
-- The invoker RPC needs only this pure timestamp helper, which reads no data.
GRANT EXECUTE ON FUNCTION private.notification_room_start(text,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.reserve_room_seat() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NEW.student_key<>auth.uid()::text THEN RAISE EXCEPTION 'Conta inválida'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.rooms r WHERE r.id=NEW.room_id AND
 (public.has_role(auth.uid(),'admin') OR EXISTS(SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records c ON c.id=e.course_id
 WHERE e.student_id=auth.uid() AND e.status='active' AND e.teacher_id=r.owner_id AND c.data->>'lang'=r.lang AND c.data->>'level'=r.level))) THEN RAISE EXCEPTION 'Sala não vinculada à sua matrícula'; END IF;
 UPDATE public.rooms r SET seats=seats+1 WHERE id=NEW.room_id AND seats<capacity AND NOT closed
 AND (private.notification_room_start(date_label,time) IS NULL OR private.notification_room_start(date_label,time)+duration_minutes*interval '1 minute'>now());
 IF NOT FOUND THEN RAISE EXCEPTION 'Sala sem vagas, fechada ou encerrada'; END IF;
 RETURN NEW;
END $$;
DROP POLICY meetings_read ON public.academy_meetings;
CREATE POLICY meetings_read ON public.academy_meetings FOR SELECT TO authenticated USING(
 public.has_role(auth.uid(),'admin') OR EXISTS(SELECT 1 FROM public.rooms r WHERE r.id=academy_meetings.room_id AND (
 r.owner_id=auth.uid() OR (r.live AND NOT r.closed AND private.notification_room_start(r.date_label,r.time)+r.duration_minutes*interval '1 minute'>now()
 AND EXISTS(SELECT 1 FROM public.bookings b WHERE b.room_id=r.id AND b.student_key=auth.uid()::text))
 )));
CREATE FUNCTION private.notify_room_live() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT NEW.live OR NEW.closed OR (OLD.live AND NOT OLD.closed) THEN RETURN NEW; END IF;
 IF private.notification_room_start(NEW.date_label,NEW.time) IS NULL OR private.notification_room_start(NEW.date_label,NEW.time)+NEW.duration_minutes*interval '1 minute'<=now() THEN RETURN NEW; END IF;
 INSERT INTO private.academy_notification_queue(recipient_id,kind,source_id,dedupe_key,payload,expires_at)
 SELECT p.id,'classReminders',b.id::text,'live:'||b.id||':'||NEW.date_label||':'||NEW.time,
 jsonb_build_object('title','Estamos ao vivo!','body','Sua aula de '||NEW.lang||' com '||NEW.prof||' já começou. Sua vaga está reservada.','path','/aluno/agendar'),
 private.notification_room_start(NEW.date_label,NEW.time)+NEW.duration_minutes*interval '1 minute'
 FROM public.bookings b JOIN public.profiles p ON p.id::text=b.student_key
 WHERE b.room_id=NEW.id AND EXISTS(SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records c ON c.id=e.course_id WHERE e.student_id=p.id AND e.teacher_id=NEW.owner_id AND e.status='active' AND c.data->>'lang'=NEW.lang AND c.data->>'level'=NEW.level)
 ON CONFLICT(dedupe_key) DO NOTHING;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.notify_room_live() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER notify_room_live AFTER UPDATE OF live,closed ON public.rooms FOR EACH ROW EXECUTE FUNCTION private.notify_room_live();
CREATE OR REPLACE FUNCTION public.vyron_notification_claim(batch_size integer DEFAULT 20) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE settings private.academy_notification_settings; results jsonb; local_now timestamp:=now() AT TIME ZONE 'America/Sao_Paulo';
BEGIN
 -- One database transaction serializes discovery; SKIP LOCKED and tokens protect delivery ownership.
 PERFORM pg_advisory_xact_lock(1379224202);
 SELECT * INTO settings FROM private.academy_notification_settings WHERE id;
 UPDATE private.academy_notification_settings SET last_run_at=now(),last_error=null WHERE id;
 IF NOT settings.enabled THEN RETURN '[]'::jsonb; END IF;
 UPDATE private.academy_notification_queue SET status='uncertain',error_code='worker_interrupted'
 WHERE status='sending' AND claimed_at<now()-interval '10 minutes';
 -- Bookings created after installation only. Never replay historical communications.
 INSERT INTO private.academy_notification_queue(recipient_id,kind,source_id,dedupe_key,payload,expires_at)
 SELECT p.id,'classReminders',b.id::text,'booking:'||b.id||':'||r.date_label||':'||r.time,
 jsonb_build_object('title','Sua aula começa em breve','body','Sua aula de '||r.lang||' está marcada para '||r.date_label||' às '||r.time||' (horário de Brasília).','path','/aluno/agendar'),
 private.notification_room_start(r.date_label,r.time)
 FROM public.bookings b JOIN public.rooms r ON r.id=b.room_id JOIN public.profiles p ON p.id::text=b.student_key
 WHERE NOT r.closed AND b.created_at>=settings.started_at AND r.date_label ~ '^\d{4}-\d{2}-\d{2}$' AND r.time ~ '^\d{2}:\d{2}$'
 AND CASE WHEN r.date_label ~ '^\d{4}-\d{2}-\d{2}$' AND r.time ~ '^\d{2}:\d{2}$' THEN
 private.notification_room_start(r.date_label,r.time)>now()
 AND private.notification_room_start(r.date_label,r.time)<=now()+interval '1 hour' ELSE false END
 AND EXISTS(SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records c ON c.id=e.course_id WHERE e.student_id=p.id AND e.teacher_id=r.owner_id AND e.status='active' AND c.data->>'lang'=r.lang AND c.data->>'level'=r.level)
 ON CONFLICT(dedupe_key) DO NOTHING;
 -- Weekly digest: Monday 09:00–10:00 Brasília, explicit opt-in only.
 IF extract(isodow FROM local_now)=1 AND extract(hour FROM local_now)=9 THEN
 INSERT INTO private.academy_notification_queue(recipient_id,kind,source_id,dedupe_key,payload)
 SELECT p.id,'weeklySummary',date_trunc('week',local_now)::date::text,'weekly:'||p.id||':'||date_trunc('week',local_now)::date,
 jsonb_build_object('title','Seu resumo semanal de estudos','body','Na última semana você concluiu '||(SELECT count(*) FROM public.academy_progress g WHERE g.user_id=p.id AND g.completed_at>=now()-interval '7 days')||' aula(s). Continue acompanhando seu progresso na plataforma.','path','/aluno/progresso')
 FROM public.profiles p WHERE private.notification_preference(p.id,'weeklySummary') AND EXISTS(SELECT 1 FROM public.academy_enrollments e WHERE e.student_id=p.id AND e.status='active')
 ON CONFLICT(dedupe_key) DO NOTHING;
 END IF;
 -- Recheck preferences and current authorization immediately before claiming.
 UPDATE private.academy_notification_queue q SET status='cancelled' WHERE q.status='pending' AND (
 q.expires_at<=now() OR NOT private.notification_preference(q.recipient_id,q.kind)
 OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=q.recipient_id AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL AND coalesce(u.banned_until,now())<=now() AND u.email !~* '\.invalid$')
 OR (q.kind='classReminders' AND NOT EXISTS(SELECT 1 FROM public.bookings b JOIN public.rooms r ON r.id=b.room_id WHERE b.id::text=q.source_id AND b.student_key=q.recipient_id::text AND (q.dedupe_key='booking:'||b.id||':'||r.date_label||':'||r.time OR (q.dedupe_key='live:'||b.id||':'||r.date_label||':'||r.time AND r.live)) AND NOT r.closed AND EXISTS(SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records c ON c.id=e.course_id WHERE e.student_id=q.recipient_id AND e.teacher_id=r.owner_id AND e.status='active' AND c.data->>'lang'=r.lang AND c.data->>'level'=r.level)))
 OR (q.kind='assessments' AND NOT EXISTS(SELECT 1 FROM public.assessments a WHERE a.id=q.source_id AND private.notification_assigned(a,q.recipient_id)))
 OR (q.kind='messages' AND NOT EXISTS(SELECT 1 FROM public.academy_messages m WHERE m.id::text=q.source_id AND m.recipient_id=q.recipient_id AND (EXISTS(SELECT 1 FROM public.user_roles WHERE user_id IN(m.sender_id,m.recipient_id) AND role='admin') OR EXISTS(SELECT 1 FROM public.academy_enrollments e WHERE e.status='active' AND ((e.student_id=m.sender_id AND e.teacher_id=m.recipient_id) OR (e.teacher_id=m.sender_id AND e.student_id=m.recipient_id))))))
 OR (q.kind='weeklySummary' AND NOT EXISTS(SELECT 1 FROM public.academy_enrollments e WHERE e.student_id=q.recipient_id AND e.status='active'))
 );
 WITH candidates AS(SELECT id FROM private.academy_notification_queue WHERE status='pending' AND due_at<=now() ORDER BY due_at LIMIT least(greatest(batch_size,1),50) FOR UPDATE SKIP LOCKED),
 claimed AS(UPDATE private.academy_notification_queue q SET status='sending',attempts=attempts+1,claim_token=gen_random_uuid(),claimed_at=now() FROM candidates c WHERE q.id=c.id RETURNING q.*)
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'token',q.claim_token,'email',u.email,'payload',q.payload)),'[]'::jsonb) INTO results FROM claimed q JOIN auth.users u ON u.id=q.recipient_id;
 RETURN results;
END $$;
-- Starter topics remain editable in the administrator's existing catalog.
INSERT INTO public.academy_records(kind,title,data,owner_id,published)
SELECT 'languages',l.title,jsonb_build_object('code',l.code,'countryCode',l.country),a.user_id,true
FROM (VALUES('Inglês','en','us'),('Espanhol','es','es'),('Japonês','ja','jp'),('Italiano','it','it')) l(title,code,country)
CROSS JOIN public.user_roles a
WHERE a.role='admin' AND NOT EXISTS(SELECT 1 FROM public.academy_records r WHERE r.kind='languages' AND lower(r.title)=lower(l.title));
