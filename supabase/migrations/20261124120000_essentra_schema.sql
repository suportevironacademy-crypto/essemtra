-- ============================================================================
-- ESSENTRA — Escola de Reconstrução Emocional
-- Schema extension for the full platform (brief items 1–30).
-- Reuses existing academy_* tables; adds diary, community, journey,
-- personal history, EVA knowledge base, notifications, platform settings,
-- subscriptions/payments stubs, and audit logs.
-- ============================================================================

-- 1. Emotional Diary (private by RLS)
CREATE TABLE IF NOT EXISTS public.essentra_diary_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entry_date date NOT NULL DEFAULT CURRENT_DATE,
  mood text CHECK (mood IN ('grata','calma','esperançosa','reflexiva','triste','ansiosa','raiva','cansada')),
  thoughts text,
  events text,
  reflections text,
  learnings text,
  goals text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS essentra_diary_user_date_idx ON public.essentra_diary_entries(user_id, entry_date DESC);
ALTER TABLE public.essentra_diary_entries ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_diary_self' AND tablename='essentra_diary_entries') THEN
    CREATE POLICY essentra_diary_self ON public.essentra_diary_entries
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;
END $$;

-- 2. Journey Days & Activities (30-day plan)
CREATE TABLE IF NOT EXISTS public.essentra_journey_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.academy_courses(id) ON DELETE CASCADE,
  day_number integer NOT NULL CHECK (day_number BETWEEN 1 AND 90),
  title text NOT NULL,
  lesson_id uuid REFERENCES public.academy_lessons(id),
  exercise_id uuid,
  reflection_prompt text,
  audio_url text,
  activity_text text,
  goal_text text,
  release_mode text NOT NULL DEFAULT 'immediate' CHECK (release_mode IN ('immediate','progressive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(course_id, day_number)
);
CREATE TABLE IF NOT EXISTS public.essentra_journey_activity_completions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  journey_day_id uuid NOT NULL REFERENCES public.essentra_journey_days(id) ON DELETE CASCADE,
  completed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, journey_day_id)
);
ALTER TABLE public.essentra_journey_activity_completions ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_journey_comp_self' AND tablename='essentra_journey_activity_completions') THEN
    CREATE POLICY essentra_journey_comp_self ON public.essentra_journey_activity_completions
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;
END $$;

-- 3. Personal History Map (private timeline)
CREATE TABLE IF NOT EXISTS public.essentra_personal_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_date date,
  title text NOT NULL,
  description text,
  category text CHECK (category IN ('momento','experiencia','aprendizado','padrao','mudanca','objetivo')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.essentra_personal_history ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_history_self' AND tablename='essentra_personal_history') THEN
    CREATE POLICY essentra_history_self ON public.essentra_personal_history
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;
END $$;

-- 4. Community
CREATE TABLE IF NOT EXISTS public.essentra_community_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'geral',
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  body text NOT NULL,
  image_urls text[],
  pinned boolean NOT NULL DEFAULT false,
  is_official boolean NOT NULL DEFAULT false,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.essentra_community_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.essentra_community_posts(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  parent_comment_id uuid REFERENCES public.essentra_community_comments(id) ON DELETE CASCADE,
  body text NOT NULL,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.essentra_community_likes (
  post_id uuid NOT NULL REFERENCES public.essentra_community_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(post_id, user_id)
);
CREATE TABLE IF NOT EXISTS public.essentra_community_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('post','comment')),
  target_id uuid NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','reviewed','resolved')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.essentra_community_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.essentra_community_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.essentra_community_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.essentra_community_reports ENABLE ROW LEVEL SECURITY;
-- Students can read non-hidden posts/comments; authors + admins can manage.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_posts_read' AND tablename='essentra_community_posts') THEN
    CREATE POLICY essentra_posts_read ON public.essentra_community_posts FOR SELECT
      USING (hidden = false OR author_id = auth.uid() OR public.has_role(auth.uid(),'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_posts_write' AND tablename='essentra_community_posts') THEN
    CREATE POLICY essentra_posts_write ON public.essentra_community_posts
      USING (author_id = auth.uid() OR public.has_role(auth.uid(),'admin'))
      WITH CHECK (author_id = auth.uid() OR public.has_role(auth.uid(),'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_comments_read' AND tablename='essentra_community_comments') THEN
    CREATE POLICY essentra_comments_read ON public.essentra_community_comments FOR SELECT
      USING (hidden = false OR author_id = auth.uid() OR public.has_role(auth.uid(),'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_comments_write' AND tablename='essentra_community_comments') THEN
    CREATE POLICY essentra_comments_write ON public.essentra_community_comments
      USING (author_id = auth.uid() OR public.has_role(auth.uid(),'admin'))
      WITH CHECK (author_id = auth.uid() OR public.has_role(auth.uid(),'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_likes_self' AND tablename='essentra_community_likes') THEN
    CREATE POLICY essentra_likes_self ON public.essentra_community_likes
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_reports_insert' AND tablename='essentra_community_reports') THEN
    CREATE POLICY essentra_reports_insert ON public.essentra_community_reports FOR INSERT
      WITH CHECK (reporter_id = auth.uid());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_reports_admin' AND tablename='essentra_community_reports') THEN
    CREATE POLICY essentra_reports_admin ON public.essentra_community_reports FOR ALL
      USING (public.has_role(auth.uid(),'admin'));
  END IF;
END $$;

-- 5. EVA Knowledge Base & Settings
CREATE TABLE IF NOT EXISTS public.essentra_ai_knowledge_base (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  content text NOT NULL,
  tags text[] NOT NULL DEFAULT '{}',
  source_type text NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual','material','lesson','faq')),
  source_id uuid,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.essentra_ai_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  value jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- EVA conversations reuse ai_conversations/ai_messages where possible;
-- this table stores per-conversation metadata specific to EVA persona.
CREATE TABLE IF NOT EXISTS public.essentra_eva_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.essentra_eva_conversations ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_eva_conv_self' AND tablename='essentra_eva_conversations') THEN
    CREATE POLICY essentra_eva_conv_self ON public.essentra_eva_conversations
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;
END $$;

-- EVA messages (chat history per conversation; private via conversation owner)
CREATE TABLE IF NOT EXISTS public.essentra_eva_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.essentra_eva_conversations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','eva')),
  content text NOT NULL CHECK (length(content) BETWEEN 1 AND 20000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS essentra_eva_messages_conv_idx
  ON public.essentra_eva_messages(conversation_id, created_at);
ALTER TABLE public.essentra_eva_messages ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_eva_msgs_self' AND tablename='essentra_eva_messages') THEN
    CREATE POLICY essentra_eva_msgs_self ON public.essentra_eva_messages
      USING (EXISTS (
        SELECT 1 FROM public.essentra_eva_conversations c
        WHERE c.id = conversation_id AND c.user_id = auth.uid()
      ))
      WITH CHECK (EXISTS (
        SELECT 1 FROM public.essentra_eva_conversations c
        WHERE c.id = conversation_id AND c.user_id = auth.uid()
      ));
  END IF;
END $$;

-- 6. Notifications
CREATE TABLE IF NOT EXISTS public.essentra_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('new_lesson','new_module','live_reminder','announcement','support_reply','certificate','completion','activity')),
  title text NOT NULL,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS essentra_notif_user_unread_idx ON public.essentra_notifications(user_id, read_at) WHERE read_at IS NULL;
ALTER TABLE public.essentra_notifications ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_notif_self' AND tablename='essentra_notifications') THEN
    CREATE POLICY essentra_notif_self ON public.essentra_notifications
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;
END $$;

-- 7. Live Class Reminders
CREATE TABLE IF NOT EXISTS public.essentra_live_class_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  lesson_id uuid NOT NULL REFERENCES public.academy_lessons(id) ON DELETE CASCADE,
  reminded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, lesson_id)
);
ALTER TABLE public.essentra_live_class_reminders ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_reminder_self' AND tablename='essentra_live_class_reminders') THEN
    CREATE POLICY essentra_reminder_self ON public.essentra_live_class_reminders
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;
END $$;

-- 8. Platform Settings (admin-only)
CREATE TABLE IF NOT EXISTS public.essentra_platform_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}',
  updated_by uuid REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.essentra_platform_settings ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_settings_admin' AND tablename='essentra_platform_settings') THEN
    CREATE POLICY essentra_settings_admin ON public.essentra_platform_settings FOR ALL
      USING (public.has_role(auth.uid(),'admin'))
      WITH CHECK (public.has_role(auth.uid(),'admin'));
  END IF;
END $$;
-- Seed default completion threshold (90%)
INSERT INTO public.essentra_platform_settings(key, value)
VALUES ('video_completion_threshold', '0.9'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 9. Subscriptions & Payments (architecture prepared; gateway integration later)
CREATE TABLE IF NOT EXISTS public.essentra_subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  monthly_cents integer NOT NULL DEFAULT 0,
  annual_cents integer NOT NULL DEFAULT 0,
  lifetime_cents integer NOT NULL DEFAULT 0,
  trial_days integer NOT NULL DEFAULT 0,
  features text[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.essentra_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.essentra_subscription_plans(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','trialing','past_due','canceled','expired')),
  current_period_start timestamptz NOT NULL DEFAULT now(),
  current_period_end timestamptz,
  canceled_at timestamptz,
  external_id text, -- gateway subscription id
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.essentra_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid REFERENCES public.essentra_subscriptions(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount_cents integer NOT NULL,
  currency text NOT NULL DEFAULT 'BRL',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','refunded')),
  provider text,
  external_id text,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.essentra_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.essentra_payments ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_sub_self' AND tablename='essentra_subscriptions') THEN
    CREATE POLICY essentra_sub_self ON public.essentra_subscriptions FOR SELECT
      USING (user_id = auth.uid() OR public.has_role(auth.uid(),'admin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_pay_self' AND tablename='essentra_payments') THEN
    CREATE POLICY essentra_pay_self ON public.essentra_payments FOR SELECT
      USING (user_id = auth.uid() OR public.has_role(auth.uid(),'admin'));
  END IF;
END $$;

-- 10. Audit Logs (admin-only)
CREATE TABLE IF NOT EXISTS public.essentra_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.essentra_audit_logs ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_audit_admin' AND tablename='essentra_audit_logs') THEN
    CREATE POLICY essentra_audit_admin ON public.essentra_audit_logs FOR ALL
      USING (public.has_role(auth.uid(),'admin'))
      WITH CHECK (public.has_role(auth.uid(),'admin'));
  END IF;
END $$;

-- 11. Lesson Notes & Comments (student private notes + mentor Q&A)
CREATE TABLE IF NOT EXISTS public.essentra_lesson_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  lesson_id uuid NOT NULL REFERENCES public.academy_lessons(id) ON DELETE CASCADE,
  video_position_seconds numeric,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.essentra_lesson_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id uuid NOT NULL REFERENCES public.academy_lessons(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  parent_comment_id uuid REFERENCES public.essentra_lesson_comments(id) ON DELETE CASCADE,
  body text NOT NULL,
  resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.essentra_lesson_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.essentra_lesson_comments ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_notes_self' AND tablename='essentra_lesson_notes') THEN
    CREATE POLICY essentra_notes_self ON public.essentra_lesson_notes
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_comments_enrolled' AND tablename='essentra_lesson_comments') THEN
    -- Allow enrolled students and teachers/admins to read/write lesson comments
    CREATE POLICY essentra_comments_enrolled ON public.essentra_lesson_comments
      USING (
        author_id = auth.uid()
        OR public.has_role(auth.uid(),'admin')
        OR public.has_role(auth.uid(),'professor')
        OR EXISTS (
          SELECT 1 FROM public.academy_enrollments e
          JOIN public.academy_records l ON l.id = lesson_id
          WHERE e.student_user_id = auth.uid()
            AND e.course_id = (l.data->>'courseId')::uuid
            AND e.status = 'active'
        )
      )
      WITH CHECK (author_id = auth.uid());
  END IF;
END $$;

-- 12. Emotional Assessments (self-assessment, NOT clinical diagnosis)
CREATE TABLE IF NOT EXISTS public.essentra_emotional_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  questions jsonb NOT NULL DEFAULT '[]',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.essentra_emotional_assessment_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id uuid NOT NULL REFERENCES public.essentra_emotional_assessments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  answers jsonb NOT NULL DEFAULT '{}',
  score numeric,
  completed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.essentra_emotional_assessment_responses ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='essentra_assess_resp_self' AND tablename='essentra_emotional_assessment_responses') THEN
    CREATE POLICY essentra_assess_resp_self ON public.essentra_emotional_assessment_responses
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;
END $$;

-- Trigger helper for updated_at
CREATE OR REPLACE FUNCTION public.essentra_set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 13. Public media bucket (brand images: lion card, hero banner, module covers)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('essentra-media', 'essentra-media', true, 5242880, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS essentra_media_admin_write ON storage.objects;
DROP POLICY IF EXISTS essentra_media_read ON storage.objects;
CREATE POLICY essentra_media_admin_write ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'essentra-media' AND public.has_role(auth.uid(),'admin'));
CREATE POLICY essentra_media_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'essentra-media');

-- Apply updated_at triggers to relevant tables
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'essentra_diary_entries','essentra_personal_history',
    'essentra_community_posts','essentra_ai_knowledge_base',
    'essentra_ai_settings','essentra_eva_conversations',
    'essentra_platform_settings','essentra_subscription_plans',
    'essentra_subscriptions','essentra_lesson_notes',
    'essentra_emotional_assessments'
  ]) LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', 'essentra_upd_' || t, t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.essentra_set_updated_at()', 'essentra_upd_' || t, t);
  END LOOP;
END $$;