-- Reconciliação do schema criado fora do versionamento.
--
-- Estas 17 tabelas existem no projeto hospedado (VYRON ACADEMY) mas não constam
-- em nenhuma migration do repositório: foram criadas direto no banco pelo editor
-- do Lovable. Junto com elas, faltavam as funções, policies e triggers que as
-- sustentam. Sem este arquivo, recriar o ambiente a partir do repositório gera um
-- banco incompleto — certificados, acompanhamento de aulas, suporte, cadastro de
-- alunos e comunicados da Escola Norkut simplesmente não funcionariam.
--
-- Tudo aqui é idempotente: aplicar em um banco que já tem estes objetos não
-- altera nem apaga dados. O conteúdo reproduz o estado atual do projeto hospedado.
--
-- Contexto: a migration 20261027120000_norkut_catalog.sql foi marcada como
-- aplicada sem ter sido executada por este repositório (as tabelas já existiam).
-- O bloco final ajusta o que aquela migration descreve de forma diferente do real.

-- ============================================================================
-- Funções de apoio
-- ============================================================================

-- private.valid_student_cpf
CREATE OR REPLACE FUNCTION private.valid_student_cpf(cpf text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE size integer; i integer; total integer; digit integer;
BEGIN
 IF cpf IS NULL OR cpf !~ '^[0-9]{11}$' OR cpf=repeat(substr(cpf,1,1),11) THEN RETURN false; END IF;
 FOREACH size IN ARRAY ARRAY[9,10] LOOP
  total:=0;
  FOR i IN 1..size LOOP total:=total+substr(cpf,i,1)::integer*(size+2-i); END LOOP;
  digit:=(total*10)%11; IF digit=10 THEN digit:=0; END IF;
  IF digit<>substr(cpf,size+1,1)::integer THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $function$;

-- private.can_support_student
CREATE OR REPLACE FUNCTION private.can_support_student(target uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT auth.uid() IS NOT NULL AND public.has_role(auth.uid(),'admin') AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=target AND role='aluno') AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=target AND role IN('admin','professor'))
$function$;

-- private.can_review_teacher
CREATE OR REPLACE FUNCTION private.can_review_teacher(teacher uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select auth.uid() is not null
    and exists(select 1 from public.user_roles where user_id=auth.uid() and role='admin')
    and exists(select 1 from public.user_roles where user_id=teacher and role='professor')
$function$;

-- Permissões das funções (idênticas ao projeto hospedado).
REVOKE ALL ON FUNCTION private.valid_student_cpf(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.valid_student_cpf(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION private.can_support_student(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_support_student(uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.can_review_teacher(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_review_teacher(uuid) TO authenticated, service_role;

-- ============================================================================
-- Tabelas
-- ============================================================================

-- Regras de emissão de certificado por curso, e a assinatura do professor.
CREATE TABLE IF NOT EXISTS public.academy_certificate_rules (
  course_id uuid NOT NULL,
  required_lessons integer NOT NULL,
  teacher_id uuid NOT NULL,
  hours numeric(8,2),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_certificate_rules_pkey PRIMARY KEY (course_id),
  CONSTRAINT academy_certificate_rules_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.academy_records(id),
  CONSTRAINT academy_certificate_rules_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES public.profiles(id),
  CONSTRAINT academy_certificate_rules_hours_check CHECK (hours > 0 AND hours <= 10000),
  CONSTRAINT academy_certificate_rules_required_lessons_check CHECK (required_lessons >= 1 AND required_lessons <= 10000)
);
CREATE INDEX IF NOT EXISTS academy_certificate_rules_teacher_idx ON public.academy_certificate_rules (teacher_id);

CREATE TABLE IF NOT EXISTS public.academy_teacher_signatures (
  teacher_id uuid NOT NULL,
  signer_name text NOT NULL,
  image_png text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_teacher_signatures_pkey PRIMARY KEY (teacher_id),
  CONSTRAINT academy_teacher_signatures_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES public.profiles(id),
  CONSTRAINT academy_teacher_signatures_image_png_check CHECK (
    length(image_png) >= 50 AND length(image_png) <= 180000
    AND image_png ~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$'),
  CONSTRAINT academy_teacher_signatures_signer_name_check CHECK (
    length(TRIM(BOTH FROM signer_name)) >= 2 AND length(TRIM(BOTH FROM signer_name)) <= 160)
);

-- Linha única de configuração do feedback nas salas ao vivo.
CREATE TABLE IF NOT EXISTS public.academy_classroom_features (
  id boolean NOT NULL DEFAULT true,
  feedback_since timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_classroom_features_pkey PRIMARY KEY (id),
  CONSTRAINT academy_classroom_features_id_check CHECK (id)
);

-- Reuniões internas da equipe (professores e administração).
CREATE TABLE IF NOT EXISTS public.academy_faculty_meetings (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  host_id uuid NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  scheduled_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL DEFAULT 60,
  status text NOT NULL DEFAULT 'scheduled',
  livekit_room_name text NOT NULL,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_faculty_meetings_pkey PRIMARY KEY (id),
  CONSTRAINT academy_faculty_meetings_livekit_room_name_key UNIQUE (livekit_room_name),
  CONSTRAINT academy_faculty_meetings_host_id_fkey FOREIGN KEY (host_id) REFERENCES auth.users(id),
  CONSTRAINT academy_faculty_meetings_description_check CHECK (length(description) <= 2000),
  CONSTRAINT academy_faculty_meetings_duration_minutes_check CHECK (duration_minutes >= 15 AND duration_minutes <= 240),
  CONSTRAINT academy_faculty_meetings_status_check CHECK (status IN ('scheduled','starting','live','ended','cancelled')),
  CONSTRAINT academy_faculty_meetings_title_check CHECK (length(title) >= 1 AND length(title) <= 160)
);
CREATE INDEX IF NOT EXISTS faculty_meetings_host_idx ON public.academy_faculty_meetings (host_id);
CREATE INDEX IF NOT EXISTS faculty_meetings_schedule_idx ON public.academy_faculty_meetings (scheduled_at);

CREATE TABLE IF NOT EXISTS public.academy_faculty_microphones (
  meeting_id uuid NOT NULL,
  user_id uuid NOT NULL,
  allowed boolean NOT NULL DEFAULT false,
  CONSTRAINT academy_faculty_microphones_pkey PRIMARY KEY (meeting_id, user_id),
  CONSTRAINT academy_faculty_microphones_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.academy_faculty_meetings(id) ON DELETE CASCADE,
  CONSTRAINT academy_faculty_microphones_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS faculty_mic_user_idx ON public.academy_faculty_microphones (user_id);

-- Acompanhamento de vídeo-aulas e o agregado diário usado nos relatórios.
CREATE TABLE IF NOT EXISTS public.academy_lesson_watch (
  user_id uuid NOT NULL,
  lesson_id uuid NOT NULL,
  "position" numeric NOT NULL DEFAULT 0,
  duration numeric NOT NULL DEFAULT 0,
  ranges jsonb NOT NULL DEFAULT '[]'::jsonb,
  watched_seconds numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_lesson_watch_pkey PRIMARY KEY (user_id, lesson_id),
  CONSTRAINT academy_lesson_watch_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES public.academy_records(id) ON DELETE CASCADE,
  CONSTRAINT academy_lesson_watch_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT academy_lesson_watch_check CHECK ("position" >= 0 AND duration >= 0 AND watched_seconds >= 0 AND watched_seconds <= duration)
);
CREATE INDEX IF NOT EXISTS academy_lesson_watch_lesson_idx ON public.academy_lesson_watch (lesson_id);

CREATE TABLE IF NOT EXISTS public.academy_lesson_watch_daily (
  user_id uuid NOT NULL,
  lesson_id uuid NOT NULL,
  watch_date date NOT NULL,
  watched_seconds numeric NOT NULL DEFAULT 0,
  playback_seconds numeric NOT NULL DEFAULT 0,
  CONSTRAINT academy_lesson_watch_daily_pkey PRIMARY KEY (user_id, lesson_id, watch_date),
  CONSTRAINT academy_lesson_watch_daily_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES public.academy_records(id) ON DELETE CASCADE,
  CONSTRAINT academy_lesson_watch_daily_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT academy_lesson_watch_daily_playback_seconds_check CHECK (playback_seconds >= 0),
  CONSTRAINT academy_lesson_watch_daily_watched_seconds_check CHECK (watched_seconds >= 0)
);
CREATE INDEX IF NOT EXISTS academy_watch_daily_date_idx ON public.academy_lesson_watch_daily (watch_date);
CREATE INDEX IF NOT EXISTS academy_watch_daily_lesson_idx ON public.academy_lesson_watch_daily (lesson_id);

-- Lotes idempotentes de progresso de vídeo enviados pelo player.
CREATE TABLE IF NOT EXISTS public.academy_watch_packets (
  user_id uuid NOT NULL,
  event_key text NOT NULL,
  lesson_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_watch_packets_pkey PRIMARY KEY (user_id, event_key),
  CONSTRAINT academy_watch_packets_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES public.academy_records(id) ON DELETE CASCADE,
  CONSTRAINT academy_watch_packets_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT academy_watch_packets_event_key_check CHECK (length(event_key) >= 10 AND length(event_key) <= 100)
);
CREATE INDEX IF NOT EXISTS academy_watch_packets_lesson_idx ON public.academy_watch_packets (lesson_id);

-- Avaliação da aula ao vivo (1 a 3) e liberação de microfone.
CREATE TABLE IF NOT EXISTS public.academy_live_feedback (
  session_id uuid NOT NULL,
  user_id uuid NOT NULL,
  rating smallint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_live_feedback_pkey PRIMARY KEY (session_id, user_id),
  CONSTRAINT academy_live_feedback_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.academy_live_sessions(id) ON DELETE CASCADE,
  CONSTRAINT academy_live_feedback_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT academy_live_feedback_rating_check CHECK (rating IN (1, 2, 3))
);
CREATE INDEX IF NOT EXISTS academy_live_feedback_user_idx ON public.academy_live_feedback (user_id, session_id);

CREATE TABLE IF NOT EXISTS public.academy_live_mic_permissions (
  session_id uuid NOT NULL,
  user_id uuid NOT NULL,
  allowed boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_live_mic_permissions_pkey PRIMARY KEY (session_id, user_id),
  CONSTRAINT academy_live_mic_permissions_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.academy_live_sessions(id) ON DELETE CASCADE,
  CONSTRAINT academy_live_mic_permissions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS academy_live_mic_user_idx ON public.academy_live_mic_permissions (user_id);

-- Cadastro do aluno: contato de WhatsApp e dados de matrícula.
CREATE TABLE IF NOT EXISTS public.academy_student_contacts (
  user_id uuid NOT NULL,
  whatsapp_e164 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_student_contacts_pkey PRIMARY KEY (user_id),
  CONSTRAINT academy_student_contacts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT academy_student_contacts_whatsapp_e164_check CHECK (whatsapp_e164 ~ '^\+[1-9][0-9]{7,14}$')
);

CREATE TABLE IF NOT EXISTS public.academy_student_registrations (
  user_id uuid NOT NULL,
  full_name text NOT NULL,
  cpf text NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_student_registrations_pkey PRIMARY KEY (user_id),
  CONSTRAINT academy_student_registrations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT academy_student_registrations_cpf_check CHECK (private.valid_student_cpf(cpf)),
  CONSTRAINT academy_student_registrations_full_name_check CHECK (
    length(full_name) >= 5 AND length(full_name) <= 160
    AND full_name ~ '^[[:alpha:]][[:alpha:].''’-]*([ ][[:alpha:]][[:alpha:].''’-]*)+$')
);

-- Atendimento: estado da conversa e histórico (IA e humano).
CREATE TABLE IF NOT EXISTS public.academy_support_cases (
  user_id uuid NOT NULL,
  mode text NOT NULL DEFAULT 'ai',
  department text NOT NULL DEFAULT 'suporte',
  reason text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_support_cases_pkey PRIMARY KEY (user_id),
  CONSTRAINT academy_support_cases_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id),
  CONSTRAINT academy_support_cases_department_check CHECK (department IN ('suporte','financeiro')),
  CONSTRAINT academy_support_cases_mode_check CHECK (mode IN ('ai','human')),
  CONSTRAINT academy_support_cases_reason_check CHECK (length(reason) <= 500)
);

CREATE TABLE IF NOT EXISTS public.academy_support_messages (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  author_id uuid,
  channel text NOT NULL,
  author_kind text NOT NULL,
  content text NOT NULL,
  attachment_image text,
  has_attachment boolean GENERATED ALWAYS AS (attachment_image IS NOT NULL) STORED,
  request_id uuid NOT NULL,
  delivery_status text NOT NULL DEFAULT 'sent',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_support_messages_pkey PRIMARY KEY (id),
  CONSTRAINT academy_support_messages_user_id_channel_request_id_author__key UNIQUE (user_id, channel, request_id, author_kind),
  CONSTRAINT academy_support_messages_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.profiles(id),
  CONSTRAINT academy_support_messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id),
  CONSTRAINT academy_support_messages_attachment_image_check CHECK (
    attachment_image IS NULL
    OR (length(attachment_image) <= 400000 AND attachment_image ~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+$')),
  CONSTRAINT academy_support_messages_author_kind_check CHECK (author_kind IN ('user','assistant','support')),
  CONSTRAINT academy_support_messages_channel_check CHECK (channel IN ('ai','human')),
  CONSTRAINT academy_support_messages_check CHECK (
    (channel = 'ai' AND author_kind IN ('user','assistant') AND attachment_image IS NULL)
    OR (channel = 'human' AND author_kind IN ('user','support'))),
  CONSTRAINT academy_support_messages_check1 CHECK (
    (author_kind = 'assistant' AND author_id IS NULL)
    OR (author_kind <> 'assistant' AND author_id IS NOT NULL)),
  CONSTRAINT academy_support_messages_content_check CHECK (
    length(TRIM(BOTH FROM content)) >= 1 AND length(TRIM(BOTH FROM content)) <= 4000),
  CONSTRAINT academy_support_messages_delivery_status_check CHECK (delivery_status IN ('pending','sent','error'))
);
CREATE INDEX IF NOT EXISTS support_human_inbox_idx ON public.academy_support_messages (channel, created_at DESC) WHERE channel = 'human';
CREATE INDEX IF NOT EXISTS support_thread_messages_idx ON public.academy_support_messages (user_id, channel, created_at DESC, id DESC);

-- Nota interna do professor.
CREATE TABLE IF NOT EXISTS public.academy_teacher_reviews (
  teacher_id uuid NOT NULL,
  reviewer_id uuid NOT NULL,
  score smallint NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT academy_teacher_reviews_pkey PRIMARY KEY (teacher_id),
  CONSTRAINT academy_teacher_reviews_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES auth.users(id),
  CONSTRAINT academy_teacher_reviews_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT academy_teacher_reviews_score_check CHECK (score >= 0 AND score <= 100)
);
CREATE INDEX IF NOT EXISTS faculty_reviews_reviewer_idx ON public.academy_teacher_reviews (reviewer_id);

-- Comunicados automáticos da Escola Norkut.
CREATE TABLE IF NOT EXISTS public.norkut_announcements (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL,
  kind text NOT NULL,
  title text NOT NULL,
  lesson_ids text[] NOT NULL DEFAULT '{}'::text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT norkut_announcements_pkey PRIMARY KEY (id),
  CONSTRAINT norkut_announcements_course_id_fkey FOREIGN KEY (course_id) REFERENCES public.norkut_courses(id) ON DELETE CASCADE,
  CONSTRAINT norkut_announcements_kind_check CHECK (kind IN ('course','lessons','baseline'))
);
CREATE INDEX IF NOT EXISTS norkut_announcements_course ON public.norkut_announcements (course_id);
CREATE INDEX IF NOT EXISTS norkut_announcements_recent ON public.norkut_announcements (created_at DESC);

CREATE TABLE IF NOT EXISTS public.norkut_announcement_reads (
  user_id uuid NOT NULL,
  announcement_id uuid NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT norkut_announcement_reads_pkey PRIMARY KEY (user_id, announcement_id),
  CONSTRAINT norkut_announcement_reads_announcement_id_fkey FOREIGN KEY (announcement_id) REFERENCES public.norkut_announcements(id) ON DELETE CASCADE,
  CONSTRAINT norkut_announcement_reads_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS norkut_announcement_reads_event ON public.norkut_announcement_reads (announcement_id);

-- ============================================================================
-- Funções que dependem das tabelas acima
-- ============================================================================
-- private.certificate_completed_lessons
CREATE OR REPLACE FUNCTION private.certificate_completed_lessons(student uuid, course uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT count(*)::integer FROM public.academy_progress p JOIN public.academy_records l ON l.id=p.lesson_id
 WHERE p.user_id=student AND l.kind='lessons' AND l.course_id=course
$function$;

-- private.issue_completed_course_certificate
CREATE OR REPLACE FUNCTION private.issue_completed_course_certificate(student uuid, course uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE rule public.academy_certificate_rules; c public.academy_records; sig public.academy_teacher_signatures; existing uuid; completed integer; cert_id uuid;
BEGIN
 IF NOT public.has_role(student,'aluno') OR NOT EXISTS(SELECT 1 FROM public.academy_student_registrations WHERE user_id=student) THEN RETURN NULL; END IF;
 SELECT * INTO rule FROM public.academy_certificate_rules WHERE course_id=course FOR UPDATE;
 IF rule.course_id IS NULL THEN RETURN NULL; END IF;
 SELECT id INTO existing FROM public.academy_records WHERE kind='certificates' AND student_id=student AND course_id=course ORDER BY created_at LIMIT 1;
 IF existing IS NOT NULL THEN RETURN existing; END IF;
 SELECT * INTO c FROM public.academy_records WHERE id=course AND kind='courses' AND published;
 IF c.id IS NULL THEN RETURN NULL; END IF;
 completed:=private.certificate_completed_lessons(student,course);
 IF completed<rule.required_lessons THEN RETURN NULL; END IF;
 SELECT * INTO sig FROM public.academy_teacher_signatures WHERE teacher_id=rule.teacher_id;
 IF sig.teacher_id IS NULL THEN RETURN NULL; END IF;
 cert_id:=gen_random_uuid();
 INSERT INTO public.academy_records(id,kind,title,owner_id,student_id,published,data)
 VALUES(cert_id,'certificates',c.title,rule.teacher_id,student,true,jsonb_build_object(
  'courseId',course,'prof',sig.signer_name,'teacherId',rule.teacher_id,'teacherSignature',sig.image_png,
  'hours',coalesce(rule.hours,0)::text,'performance','','issuedAt',to_char(now() AT TIME ZONE 'America/Sao_Paulo','YYYY-MM-DD'),
  'code','VYR-'||upper(replace(cert_id::text,'-','')),'status','Válido','requiredLessons',rule.required_lessons,'completedLessons',completed));
 RETURN cert_id;
END $function$;

-- private.sync_course_certificates
CREATE OR REPLACE FUNCTION private.sync_course_certificates()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE entry record; course uuid;
BEGIN
 IF TG_TABLE_NAME='academy_progress' THEN
  SELECT course_id INTO course FROM public.academy_records WHERE id=NEW.lesson_id AND kind='lessons';
  IF course IS NOT NULL THEN PERFORM private.issue_completed_course_certificate(NEW.user_id,course); END IF;
 ELSE
  FOR entry IN SELECT DISTINCT p.user_id,l.course_id FROM public.academy_progress p
    JOIN public.academy_records l ON l.id=p.lesson_id AND l.kind='lessons'
    JOIN public.academy_certificate_rules r ON r.course_id=l.course_id
    WHERE (TG_TABLE_NAME='academy_certificate_rules' AND r.course_id=(to_jsonb(NEW)->>'course_id')::uuid)
       OR (TG_TABLE_NAME='academy_teacher_signatures' AND r.teacher_id=(to_jsonb(NEW)->>'teacher_id')::uuid)
  LOOP PERFORM private.issue_completed_course_certificate(entry.user_id,entry.course_id); END LOOP;
 END IF;
 RETURN NEW;
END $function$;

-- private.validate_certificate_rule
CREATE OR REPLACE FUNCTION private.validate_certificate_rule()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.academy_records WHERE id=NEW.course_id AND kind='courses') OR NOT public.has_role(NEW.teacher_id,'professor') THEN
 RAISE EXCEPTION 'Selecione um curso e um professor válidos'; END IF;
 NEW.updated_at:=now(); RETURN NEW;
END $function$;

-- private.announce_norkut_release
CREATE OR REPLACE FUNCTION private.announce_norkut_release()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE added text[]; initial_release boolean;
BEGIN
 IF NOT NEW.published THEN RETURN NEW; END IF;
 SELECT NOT EXISTS (SELECT 1 FROM public.norkut_announcements WHERE course_id=NEW.id) INTO initial_release;
 SELECT coalesce(array_agg(DISTINCT v->>'id'),'{}'::text[]) INTO added
 FROM jsonb_array_elements(NEW.videos) v
 WHERE v->>'id' IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM public.norkut_announcements a WHERE a.course_id=NEW.id AND v->>'id'=ANY(a.lesson_ids)
 );
 IF initial_release OR cardinality(added)>0 THEN
   INSERT INTO public.norkut_announcements(course_id,kind,title,lesson_ids)
   VALUES(NEW.id,CASE WHEN initial_release THEN 'course' ELSE 'lessons' END,NEW.title,added);
 END IF;
 RETURN NEW;
END;
$function$;

-- Funções internas: nunca chamadas direto pelo cliente.
REVOKE ALL ON FUNCTION private.certificate_completed_lessons(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.issue_completed_course_certificate(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.sync_course_certificates() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.validate_certificate_rule() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.announce_norkut_release() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- RLS, permissões e policies
-- ============================================================================

ALTER TABLE public.academy_certificate_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_classroom_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_faculty_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_faculty_microphones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_lesson_watch ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_lesson_watch_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_live_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_live_mic_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_student_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_student_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_support_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_teacher_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_teacher_signatures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_watch_packets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.norkut_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.norkut_announcement_reads ENABLE ROW LEVEL SECURITY;

-- anon nunca acessa estas tabelas; o acesso autenticado é limitado pelas policies.
REVOKE ALL ON public.academy_certificate_rules,
  public.academy_classroom_features,
  public.academy_faculty_meetings,
  public.academy_faculty_microphones,
  public.academy_lesson_watch,
  public.academy_lesson_watch_daily,
  public.academy_live_feedback,
  public.academy_live_mic_permissions,
  public.academy_student_contacts,
  public.academy_student_registrations,
  public.academy_support_cases,
  public.academy_support_messages,
  public.academy_teacher_reviews,
  public.academy_teacher_signatures,
  public.academy_watch_packets,
  public.norkut_announcements,
  public.norkut_announcement_reads FROM anon;
REVOKE ALL ON public.academy_certificate_rules,
  public.academy_classroom_features,
  public.academy_faculty_meetings,
  public.academy_faculty_microphones,
  public.academy_lesson_watch,
  public.academy_lesson_watch_daily,
  public.academy_live_feedback,
  public.academy_live_mic_permissions,
  public.academy_student_contacts,
  public.academy_student_registrations,
  public.academy_support_cases,
  public.academy_support_messages,
  public.academy_teacher_reviews,
  public.academy_teacher_signatures,
  public.academy_watch_packets,
  public.norkut_announcements,
  public.norkut_announcement_reads FROM authenticated;

GRANT ALL ON public.academy_certificate_rules,
  public.academy_classroom_features,
  public.academy_faculty_meetings,
  public.academy_faculty_microphones,
  public.academy_lesson_watch,
  public.academy_lesson_watch_daily,
  public.academy_live_feedback,
  public.academy_live_mic_permissions,
  public.academy_student_contacts,
  public.academy_student_registrations,
  public.academy_support_cases,
  public.academy_support_messages,
  public.academy_teacher_reviews,
  public.academy_teacher_signatures,
  public.academy_watch_packets,
  public.norkut_announcements,
  public.norkut_announcement_reads TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.academy_certificate_rules TO authenticated;
GRANT SELECT ON public.academy_faculty_meetings TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.academy_lesson_watch TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.academy_lesson_watch_daily TO authenticated;
GRANT SELECT ON public.academy_live_feedback TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.academy_student_contacts TO authenticated;
GRANT SELECT ON public.academy_student_registrations TO authenticated;
GRANT SELECT ON public.academy_support_cases TO authenticated;
GRANT SELECT, INSERT ON public.academy_support_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.academy_teacher_reviews TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.academy_teacher_signatures TO authenticated;
GRANT SELECT, INSERT ON public.academy_watch_packets TO authenticated;
GRANT SELECT, INSERT ON public.norkut_announcements TO authenticated;
GRANT SELECT, INSERT ON public.norkut_announcement_reads TO authenticated;

-- Certificados
DROP POLICY IF EXISTS certificate_rules_insert ON public.academy_certificate_rules;
CREATE POLICY certificate_rules_insert ON public.academy_certificate_rules
  FOR INSERT TO authenticated WITH CHECK (has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS certificate_rules_read ON public.academy_certificate_rules;
CREATE POLICY certificate_rules_read ON public.academy_certificate_rules
  FOR SELECT TO authenticated USING (
    has_role(auth.uid(), 'admin'::app_role)
    OR teacher_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.academy_records c
               WHERE c.id = course_id AND c.kind = 'courses' AND c.published));
DROP POLICY IF EXISTS certificate_rules_update ON public.academy_certificate_rules;
CREATE POLICY certificate_rules_update ON public.academy_certificate_rules
  FOR UPDATE TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS teacher_signature_insert ON public.academy_teacher_signatures;
CREATE POLICY teacher_signature_insert ON public.academy_teacher_signatures
  FOR INSERT TO authenticated
  WITH CHECK (teacher_id = auth.uid() AND has_role(auth.uid(), 'professor'::app_role));
DROP POLICY IF EXISTS teacher_signature_read ON public.academy_teacher_signatures;
CREATE POLICY teacher_signature_read ON public.academy_teacher_signatures
  FOR SELECT TO authenticated
  USING (teacher_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS teacher_signature_update ON public.academy_teacher_signatures;
CREATE POLICY teacher_signature_update ON public.academy_teacher_signatures
  FOR UPDATE TO authenticated
  USING (teacher_id = auth.uid() AND has_role(auth.uid(), 'professor'::app_role))
  WITH CHECK (teacher_id = auth.uid() AND has_role(auth.uid(), 'professor'::app_role));

-- Reuniões internas da equipe
DROP POLICY IF EXISTS faculty_meeting_read ON public.academy_faculty_meetings;
CREATE POLICY faculty_meeting_read ON public.academy_faculty_meetings
  FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'professor'::app_role));

-- Acompanhamento de aulas
DROP POLICY IF EXISTS watch_read ON public.academy_lesson_watch;
CREATE POLICY watch_read ON public.academy_lesson_watch
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS watch_insert ON public.academy_lesson_watch;
CREATE POLICY watch_insert ON public.academy_lesson_watch
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid()
    AND has_role(auth.uid(), 'aluno'::app_role)
    AND EXISTS (SELECT 1 FROM public.academy_records r
                WHERE r.id = lesson_id AND r.kind = 'lessons' AND r.published));
DROP POLICY IF EXISTS watch_update ON public.academy_lesson_watch;
CREATE POLICY watch_update ON public.academy_lesson_watch
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND has_role(auth.uid(), 'aluno'::app_role)
    AND EXISTS (SELECT 1 FROM public.academy_records r
                WHERE r.id = lesson_id AND r.kind = 'lessons' AND r.published));

DROP POLICY IF EXISTS watch_daily_read ON public.academy_lesson_watch_daily;
CREATE POLICY watch_daily_read ON public.academy_lesson_watch_daily
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS watch_daily_insert ON public.academy_lesson_watch_daily;
CREATE POLICY watch_daily_insert ON public.academy_lesson_watch_daily
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.academy_lesson_watch w
                WHERE w.user_id = auth.uid() AND w.lesson_id = lesson_id));
DROP POLICY IF EXISTS watch_daily_update ON public.academy_lesson_watch_daily;
CREATE POLICY watch_daily_update ON public.academy_lesson_watch_daily
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.academy_lesson_watch w
                WHERE w.user_id = auth.uid() AND w.lesson_id = lesson_id));

DROP POLICY IF EXISTS watch_packet_read ON public.academy_watch_packets;
CREATE POLICY watch_packet_read ON public.academy_watch_packets
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS watch_packet_insert ON public.academy_watch_packets;
CREATE POLICY watch_packet_insert ON public.academy_watch_packets
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid()
    AND has_role(auth.uid(), 'aluno'::app_role)
    AND EXISTS (SELECT 1 FROM public.academy_records r
                WHERE r.id = lesson_id AND r.kind = 'lessons' AND r.published));

-- Salas ao vivo
DROP POLICY IF EXISTS feedback_read ON public.academy_live_feedback;
CREATE POLICY feedback_read ON public.academy_live_feedback
  FOR SELECT TO authenticated USING (
    user_id = auth.uid()
    OR has_role(auth.uid(), 'admin'::app_role)
    OR EXISTS (SELECT 1 FROM public.academy_live_sessions s
               WHERE s.id = session_id AND s.teacher_id = auth.uid()));

-- Cadastro do aluno
DROP POLICY IF EXISTS student_contact_read ON public.academy_student_contacts;
CREATE POLICY student_contact_read ON public.academy_student_contacts
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS student_contact_insert ON public.academy_student_contacts;
CREATE POLICY student_contact_insert ON public.academy_student_contacts
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid()
    AND has_role(auth.uid(), 'aluno'::app_role)
    AND NOT has_role(auth.uid(), 'professor'::app_role)
    AND NOT has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS student_contact_update ON public.academy_student_contacts;
CREATE POLICY student_contact_update ON public.academy_student_contacts
  FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    AND has_role(auth.uid(), 'aluno'::app_role)
    AND NOT has_role(auth.uid(), 'professor'::app_role)
    AND NOT has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (
    user_id = auth.uid()
    AND has_role(auth.uid(), 'aluno'::app_role)
    AND NOT has_role(auth.uid(), 'professor'::app_role)
    AND NOT has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS registration_self_read ON public.academy_student_registrations;
CREATE POLICY registration_self_read ON public.academy_student_registrations
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Atendimento
DROP POLICY IF EXISTS support_case_read ON public.academy_support_cases;
CREATE POLICY support_case_read ON public.academy_support_cases
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS support_read ON public.academy_support_messages;
CREATE POLICY support_read ON public.academy_support_messages
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS support_human_send ON public.academy_support_messages;
CREATE POLICY support_human_send ON public.academy_support_messages
  FOR INSERT TO authenticated WITH CHECK (
    channel = 'human'
    AND author_id = auth.uid()
    AND delivery_status = 'sent'
    AND (
      (author_kind = 'user' AND user_id = auth.uid()
       AND has_role(auth.uid(), 'aluno'::app_role)
       AND NOT has_role(auth.uid(), 'professor'::app_role)
       AND NOT has_role(auth.uid(), 'admin'::app_role))
      OR (author_kind = 'support' AND private.can_support_student(user_id))));

-- Avaliação do professor
DROP POLICY IF EXISTS faculty_review_read ON public.academy_teacher_reviews;
CREATE POLICY faculty_review_read ON public.academy_teacher_reviews
  FOR SELECT TO authenticated
  USING (teacher_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS faculty_review_insert ON public.academy_teacher_reviews;
CREATE POLICY faculty_review_insert ON public.academy_teacher_reviews
  FOR INSERT TO authenticated
  WITH CHECK (private.can_review_teacher(teacher_id) AND reviewer_id = auth.uid());
DROP POLICY IF EXISTS faculty_review_update ON public.academy_teacher_reviews;
CREATE POLICY faculty_review_update ON public.academy_teacher_reviews
  FOR UPDATE TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (private.can_review_teacher(teacher_id) AND reviewer_id = auth.uid());

-- Comunicados da Escola Norkut
DROP POLICY IF EXISTS norkut_announcements_admin_read ON public.norkut_announcements;
CREATE POLICY norkut_announcements_admin_read ON public.norkut_announcements
  FOR SELECT TO authenticated USING (has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS norkut_announcements_admin_insert ON public.norkut_announcements;
CREATE POLICY norkut_announcements_admin_insert ON public.norkut_announcements
  FOR INSERT TO authenticated WITH CHECK (has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS norkut_announcements_student_read ON public.norkut_announcements;
CREATE POLICY norkut_announcements_student_read ON public.norkut_announcements
  FOR SELECT TO authenticated USING (
    kind <> 'baseline'
    AND has_role(auth.uid(), 'aluno'::app_role)
    AND EXISTS (SELECT 1 FROM public.norkut_courses c
                WHERE c.id = course_id AND c.published));

DROP POLICY IF EXISTS norkut_reads_owner_select ON public.norkut_announcement_reads;
CREATE POLICY norkut_reads_owner_select ON public.norkut_announcement_reads
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS norkut_reads_owner_insert ON public.norkut_announcement_reads;
CREATE POLICY norkut_reads_owner_insert ON public.norkut_announcement_reads
  FOR INSERT TO authenticated WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.norkut_announcements a WHERE a.id = announcement_id));

-- ============================================================================
-- Triggers
-- ============================================================================

DROP TRIGGER IF EXISTS student_contact_updated ON public.academy_student_contacts;
CREATE TRIGGER student_contact_updated BEFORE UPDATE ON public.academy_student_contacts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS validate_certificate_rule ON public.academy_certificate_rules;
CREATE TRIGGER validate_certificate_rule BEFORE INSERT OR UPDATE ON public.academy_certificate_rules
  FOR EACH ROW EXECUTE FUNCTION private.validate_certificate_rule();
DROP TRIGGER IF EXISTS sync_course_certificate_rule ON public.academy_certificate_rules;
CREATE TRIGGER sync_course_certificate_rule AFTER INSERT OR UPDATE ON public.academy_certificate_rules
  FOR EACH ROW EXECUTE FUNCTION private.sync_course_certificates();
DROP TRIGGER IF EXISTS sync_course_certificate_signature ON public.academy_teacher_signatures;
CREATE TRIGGER sync_course_certificate_signature AFTER INSERT OR UPDATE ON public.academy_teacher_signatures
  FOR EACH ROW EXECUTE FUNCTION private.sync_course_certificates();
DROP TRIGGER IF EXISTS sync_course_certificate_progress ON public.academy_progress;
CREATE TRIGGER sync_course_certificate_progress AFTER INSERT ON public.academy_progress
  FOR EACH ROW EXECUTE FUNCTION private.sync_course_certificates();

DROP TRIGGER IF EXISTS norkut_release_announcements ON public.norkut_courses;
CREATE TRIGGER norkut_release_announcements AFTER INSERT OR UPDATE ON public.norkut_courses
  FOR EACH ROW EXECUTE FUNCTION private.announce_norkut_release();

-- ============================================================================
-- Ajustes no catálogo da Escola Norkut
-- ============================================================================
--
-- 20261027120000_norkut_catalog.sql foi escrita sem acesso ao banco real e
-- diverge do que existe em produção. As correções abaixo alinham o schema
-- versionado ao projeto hospedado sem remover colunas nem dados.

-- A tabela real mantém `category` (rótulo legado) e `videos` (array usado pelo
-- player e pelos comunicados), que a migration original não previa.
ALTER TABLE public.norkut_courses
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS videos jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE public.norkut_courses SET category = '' WHERE category IS NULL;
ALTER TABLE public.norkut_courses ALTER COLUMN category SET NOT NULL;

-- Bug de produção: o editor (admin.cursos.tsx) envia cover_url/banner_url como
-- null quando o curso ainda não tem imagem, mas cover_url é NOT NULL. Salvar um
-- curso novo sem capa falha com 23502. O modelo da aplicação trata as duas
-- colunas como opcionais, então o banco é que precisa aceitar null.
ALTER TABLE public.norkut_courses ALTER COLUMN cover_url DROP NOT NULL;
ALTER TABLE public.norkut_courses ALTER COLUMN cover_url SET DEFAULT NULL;
ALTER TABLE public.norkut_courses ALTER COLUMN banner_url SET DEFAULT NULL;
UPDATE public.norkut_courses SET cover_url = NULL WHERE cover_url = '';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'norkut_courses_category_check') THEN
    ALTER TABLE public.norkut_courses ADD CONSTRAINT norkut_courses_category_check
      CHECK (length(TRIM(BOTH FROM category)) >= 1 AND length(TRIM(BOTH FROM category)) <= 80);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'norkut_courses_cover_url_check') THEN
    ALTER TABLE public.norkut_courses ADD CONSTRAINT norkut_courses_cover_url_check
      CHECK (cover_url IS NULL OR cover_url = '' OR cover_url LIKE 'https://%');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'norkut_courses_banner_url_check') THEN
    ALTER TABLE public.norkut_courses ADD CONSTRAINT norkut_courses_banner_url_check
      CHECK (banner_url IS NULL OR banner_url = '' OR banner_url LIKE 'https://%');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'norkut_courses_videos_check') THEN
    ALTER TABLE public.norkut_courses ADD CONSTRAINT norkut_courses_videos_check
      CHECK (jsonb_typeof(videos) = 'array' AND jsonb_array_length(videos) <= 150);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'norkut_published_has_video') THEN
    ALTER TABLE public.norkut_courses ADD CONSTRAINT norkut_published_has_video
      CHECK (NOT published OR jsonb_array_length(videos) > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'norkut_courses_title_check') THEN
    ALTER TABLE public.norkut_courses ADD CONSTRAINT norkut_courses_title_check
      CHECK (length(TRIM(BOTH FROM title)) >= 1 AND length(TRIM(BOTH FROM title)) <= 160);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'norkut_courses_description_check') THEN
    ALTER TABLE public.norkut_courses ADD CONSTRAINT norkut_courses_description_check
      CHECK (length(description) <= 4000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'norkut_courses_slug_format') THEN
    ALTER TABLE public.norkut_courses ADD CONSTRAINT norkut_courses_slug_format
      CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'norkut_categories_name_key') THEN
    ALTER TABLE public.norkut_categories ADD CONSTRAINT norkut_categories_name_key UNIQUE (name);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS norkut_courses_catalog ON public.norkut_courses (created_at DESC) WHERE published;

-- O projeto real usa uma policy `norkut_admin` (ALL) no lugar de `norkut_courses_admin`,
-- e restringe a leitura do aluno a quem tem assinatura ativa.
DROP POLICY IF EXISTS norkut_courses_admin ON public.norkut_courses;
DROP POLICY IF EXISTS norkut_courses_read ON public.norkut_courses;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
                 AND tablename = 'norkut_courses' AND policyname = 'norkut_admin') THEN
    DROP POLICY IF EXISTS norkut_admin ON public.norkut_courses;
CREATE POLICY norkut_admin ON public.norkut_courses
      FOR ALL TO authenticated
      USING (public.has_role(auth.uid(), 'admin'))
      WITH CHECK (public.has_role(auth.uid(), 'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
                 AND tablename = 'norkut_courses' AND policyname = 'norkut_student_read') THEN
    DROP POLICY IF EXISTS norkut_student_read ON public.norkut_courses;
CREATE POLICY norkut_student_read ON public.norkut_courses
      FOR SELECT TO authenticated USING (
        published
        AND public.has_role(auth.uid(), 'aluno')
        AND NOT public.has_role(auth.uid(), 'professor')
        AND (SELECT private.has_student_subscription()));
  END IF;
END $$;

-- Bucket de capas usado pelo editor (a migration original só criava norkut-media).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('norkut-covers', 'norkut-covers', true, 1048576, ARRAY['image/jpeg'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS norkut_covers_admin_insert ON storage.objects;
DROP POLICY IF EXISTS norkut_covers_admin_read ON storage.objects;
DROP POLICY IF EXISTS norkut_covers_admin_delete ON storage.objects;

CREATE POLICY norkut_covers_admin_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'norkut-covers' AND name ~ '^[0-9a-f-]{36}\.jpg$'
              AND public.has_role(auth.uid(), 'admin'));
CREATE POLICY norkut_covers_admin_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'norkut-covers' AND public.has_role(auth.uid(), 'admin'));
CREATE POLICY norkut_covers_admin_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'norkut-covers' AND public.has_role(auth.uid(), 'admin'));
