-- Private outbox. Only trusted workers and administrator server handlers can use its RPCs.
CREATE TABLE private.academy_notification_settings (
 id boolean PRIMARY KEY DEFAULT true CHECK(id), enabled boolean NOT NULL DEFAULT false,
 started_at timestamptz NOT NULL DEFAULT now(), last_run_at timestamptz,
 last_error text, updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO private.academy_notification_settings(id) VALUES(true);
CREATE TABLE private.academy_notification_queue (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('classReminders','assessments','messages','weeklySummary')),
 source_id text NOT NULL, dedupe_key text NOT NULL UNIQUE,
 payload jsonb NOT NULL DEFAULT '{}', due_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed','uncertain','cancelled')),
 attempts integer NOT NULL DEFAULT 0, claim_token uuid, claimed_at timestamptz,
 sent_at timestamptz, provider_id text, error_code text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX academy_notification_due ON private.academy_notification_queue(due_at) WHERE status='pending';
ALTER TABLE private.academy_notification_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.academy_notification_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.academy_notification_queue,private.academy_notification_settings FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.notification_preference(uid uuid,kind text) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=uid
 AND CASE WHEN jsonb_typeof(p.preferences->kind)='boolean' THEN (p.preferences->>kind)::boolean ELSE kind<>'weeklySummary' END)
$$;
CREATE FUNCTION private.notification_portal(uid uuid) RETURNS text
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=uid AND role='admin') THEN '/admin'
 WHEN EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=uid AND role='professor') THEN '/professor' ELSE '/aluno' END
$$;
CREATE FUNCTION private.notification_assigned(a public.assessments,uid uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(a.doc->>'published','false')='true' AND EXISTS(
 SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records c ON c.id=e.course_id
 WHERE e.student_id=uid AND e.status='active'
 AND (e.teacher_id=a.owner_id OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=a.owner_id AND role='admin'))
 AND CASE WHEN a.doc->'publication'->>'audience'='students'
 THEN coalesce(a.doc->'publication'->'studentIds','[]'::jsonb) ? uid::text
 ELSE c.data->>'lang'=coalesce(a.doc->'publication'->>'classLang',a.doc->>'lang')
 AND c.data->>'level'=coalesce(a.doc->'publication'->>'classLevel',a.doc->>'level') END)
$$;
CREATE FUNCTION private.notification_room_start(day_label text,time_label text) RETURNS timestamptz
LANGUAGE plpgsql STABLE SET search_path='' AS $$
BEGIN
 IF day_label !~ '^\d{4}-\d{2}-\d{2}$' OR time_label !~ '^\d{2}:\d{2}$' THEN RETURN null; END IF;
 RETURN (day_label||' '||time_label)::timestamp AT TIME ZONE 'America/Sao_Paulo';
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RETURN null;
END $$;
CREATE FUNCTION private.notification_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cutoff timestamptz;
BEGIN
 SELECT started_at INTO cutoff FROM private.academy_notification_settings WHERE id;
 IF TG_TABLE_NAME='academy_messages' THEN
  INSERT INTO private.academy_notification_queue(recipient_id,kind,source_id,dedupe_key,payload)
  VALUES(NEW.recipient_id,'messages',NEW.id::text,'message:'||NEW.id,
   jsonb_build_object('title','Você recebeu uma nova mensagem','body','Uma nova mensagem está disponível na sua área da VYRON Academy.','path',private.notification_portal(NEW.recipient_id)||'/mensagens'))
  ON CONFLICT(dedupe_key) DO NOTHING;
 ELSE
  IF coalesce(NEW.doc->>'published','false')<>'true' THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN IF coalesce(OLD.doc->>'published','false')='true' THEN RETURN NEW; END IF; END IF;
  INSERT INTO private.academy_notification_queue(recipient_id,kind,source_id,dedupe_key,payload)
  SELECT DISTINCT e.student_id,'assessments',NEW.id,'assessment:'||NEW.id||':'||e.student_id,
   jsonb_build_object('title','Nova avaliação disponível','body','Uma nova avaliação foi publicada para você. Acesse a plataforma para conferir as instruções e o prazo.','path','/aluno/avaliacoes')
  FROM public.academy_enrollments e WHERE private.notification_assigned(NEW,e.student_id)
  ON CONFLICT(dedupe_key) DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER academy_message_notification AFTER INSERT ON public.academy_messages FOR EACH ROW EXECUTE FUNCTION private.notification_event();
CREATE TRIGGER academy_assessment_notification AFTER INSERT OR UPDATE ON public.assessments FOR EACH ROW EXECUTE FUNCTION private.notification_event();

CREATE FUNCTION public.vyron_notification_settings(active boolean DEFAULT null) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s private.academy_notification_settings; counts jsonb;
BEGIN
 IF active IS NOT NULL THEN
  UPDATE private.academy_notification_settings SET enabled=active,updated_at=now() WHERE id;
 END IF;
 SELECT * INTO s FROM private.academy_notification_settings WHERE id;
 SELECT coalesce(jsonb_object_agg(status,n),'{}') INTO counts FROM
 (SELECT status,count(*) n FROM private.academy_notification_queue GROUP BY status) q;
 RETURN jsonb_build_object('enabled',s.enabled,'lastRunAt',s.last_run_at,'lastError',s.last_error,'counts',counts);
END $$;

CREATE FUNCTION public.vyron_notification_claim(batch_size integer DEFAULT 20) RETURNS jsonb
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
 WHERE b.created_at>=settings.started_at AND r.date_label ~ '^\d{4}-\d{2}-\d{2}$' AND r.time ~ '^\d{2}:\d{2}$'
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
 OR (q.kind='classReminders' AND NOT EXISTS(SELECT 1 FROM public.bookings b JOIN public.rooms r ON r.id=b.room_id WHERE b.id::text=q.source_id AND b.student_key=q.recipient_id::text AND q.dedupe_key='booking:'||b.id||':'||r.date_label||':'||r.time AND EXISTS(SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records c ON c.id=e.course_id WHERE e.student_id=q.recipient_id AND e.teacher_id=r.owner_id AND e.status='active' AND c.data->>'lang'=r.lang AND c.data->>'level'=r.level)))
 OR (q.kind='assessments' AND NOT EXISTS(SELECT 1 FROM public.assessments a WHERE a.id=q.source_id AND private.notification_assigned(a,q.recipient_id)))
 OR (q.kind='messages' AND NOT EXISTS(SELECT 1 FROM public.academy_messages m WHERE m.id::text=q.source_id AND m.recipient_id=q.recipient_id AND (EXISTS(SELECT 1 FROM public.user_roles WHERE user_id IN(m.sender_id,m.recipient_id) AND role='admin') OR EXISTS(SELECT 1 FROM public.academy_enrollments e WHERE e.status='active' AND ((e.student_id=m.sender_id AND e.teacher_id=m.recipient_id) OR (e.teacher_id=m.sender_id AND e.student_id=m.recipient_id))))))
 OR (q.kind='weeklySummary' AND NOT EXISTS(SELECT 1 FROM public.academy_enrollments e WHERE e.student_id=q.recipient_id AND e.status='active'))
 );
 WITH candidates AS(SELECT id FROM private.academy_notification_queue WHERE status='pending' AND due_at<=now() ORDER BY due_at LIMIT least(greatest(batch_size,1),50) FOR UPDATE SKIP LOCKED),
 claimed AS(UPDATE private.academy_notification_queue q SET status='sending',attempts=attempts+1,claim_token=gen_random_uuid(),claimed_at=now() FROM candidates c WHERE q.id=c.id RETURNING q.*)
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'token',q.claim_token,'email',u.email,'payload',q.payload)),'[]'::jsonb) INTO results FROM claimed q JOIN auth.users u ON u.id=q.recipient_id;
 RETURN results;
END $$;
CREATE FUNCTION public.vyron_notification_finish(notification_id uuid,token uuid,outcome text,provider_message_id text DEFAULT null,failure_code text DEFAULT null) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE changed integer;
BEGIN
 IF outcome NOT IN('sent','failed','uncertain','retry') THEN RAISE EXCEPTION 'Invalid outcome'; END IF;
 UPDATE private.academy_notification_queue SET
 status=CASE WHEN outcome='retry' AND attempts<5 AND expires_at>now()+interval '5 minutes' THEN 'pending' WHEN outcome='retry' THEN 'failed' ELSE outcome END,
 due_at=CASE WHEN outcome='retry' THEN now()+interval '5 minutes' ELSE due_at END,
 sent_at=CASE WHEN outcome='sent' THEN now() ELSE null END,provider_id=left(provider_message_id,200),error_code=left(failure_code,80)
 WHERE id=notification_id AND claim_token=token AND status='sending';
 GET DIAGNOSTICS changed=ROW_COUNT; RETURN changed=1;
END $$;
CREATE FUNCTION public.vyron_notification_health(failure_code text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 UPDATE private.academy_notification_settings SET last_run_at=now(),last_error=left(failure_code,80) WHERE id
$$;

-- Optional AI credential in Vault: no keys are returned to the browser.
CREATE FUNCTION public.vyron_ai_credential(action text,new_key text DEFAULT null) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE sid uuid; current_key text;
BEGIN
 IF action NOT IN('status','read','save') THEN RAISE EXCEPTION 'Invalid action'; END IF;
 SELECT id,decrypted_secret INTO sid,current_key FROM vault.decrypted_secrets WHERE name='vyron_openai_api_key' LIMIT 1;
 IF action='status' THEN RETURN jsonb_build_object('configured',sid IS NOT NULL); END IF;
 IF action='read' THEN RETURN jsonb_build_object('key',current_key); END IF;
 IF new_key IS NULL OR length(new_key)<20 OR length(new_key)>512 THEN RAISE EXCEPTION 'Invalid API key'; END IF;
 IF sid IS NULL THEN PERFORM vault.create_secret(new_key,'vyron_openai_api_key','VYRON Academy OpenAI'); ELSE PERFORM vault.update_secret(sid,new_key); END IF;
 RETURN jsonb_build_object('configured',true);
END $$;
REVOKE ALL ON FUNCTION private.notification_preference(uuid,text),private.notification_portal(uuid),private.notification_assigned(public.assessments,uuid),private.notification_event(),private.notification_room_start(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.vyron_notification_settings(boolean),public.vyron_notification_claim(integer),public.vyron_notification_finish(uuid,uuid,text,text,text),public.vyron_notification_health(text),public.vyron_ai_credential(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vyron_notification_settings(boolean),public.vyron_notification_claim(integer),public.vyron_notification_finish(uuid,uuid,text,text,text),public.vyron_notification_health(text),public.vyron_ai_credential(text,text) TO service_role;
;
