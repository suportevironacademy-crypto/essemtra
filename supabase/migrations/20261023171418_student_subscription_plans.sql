-- Additive catalogue and subscription control. Existing billing records are preserved.
CREATE TABLE public.academy_subscription_plans (
 id text PRIMARY KEY CHECK(id ~ '^[a-z][a-z0-9_-]{0,39}$'),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
 tagline text NOT NULL CHECK(length(tagline)<=120),
 monthly_cents integer NOT NULL CHECK(monthly_cents>=0),
 annual_cents integer NOT NULL CHECK(annual_cents>=0),
 monthly_live integer NOT NULL CHECK(monthly_live BETWEEN 1 AND 1000),
 benefits text[] NOT NULL CHECK(cardinality(benefits) BETWEEN 1 AND 12),
 featured boolean NOT NULL DEFAULT false,
 enabled boolean NOT NULL DEFAULT true,
 position integer NOT NULL DEFAULT 1
);
INSERT INTO public.academy_subscription_plans VALUES
 ('start','VYRON Start','COMECE SUA EVOLUÇÃO',5990,65890,4,ARRAY['Aulas gravadas inclusas','Todos os cursos disponíveis','Exercícios e avaliações','Certificado'],false,true,1),
 ('plus','VYRON Plus','EVOLUA COM MAIS INTENSIDADE',9990,109890,8,ARRAY['Aulas gravadas inclusas','Todos os cursos disponíveis','Exercícios e avaliações','Certificado'],true,true,2),
 ('pro','VYRON Pro','MÁXIMO APRENDIZADO',14900,163900,12,ARRAY['Aulas gravadas inclusas','Todos os cursos disponíveis','Exercícios e avaliações','Certificado'],false,true,3);
CREATE TABLE public.academy_subscriptions (
 user_id uuid PRIMARY KEY REFERENCES public.profiles(id),
 plan_id text NOT NULL REFERENCES public.academy_subscription_plans(id),
 cycle text NOT NULL CHECK(cycle IN ('monthly','annual')),
 status text NOT NULL CHECK(status IN ('trialing','active','expired','cancelled')),
 current_period_start timestamptz NOT NULL,
 current_period_end timestamptz NOT NULL CHECK(current_period_end>current_period_start),
 trial_used_at timestamptz,
 monthly_live integer NOT NULL CHECK(monthly_live BETWEEN 1 AND 1000),
 auto_renew boolean NOT NULL DEFAULT false
);
CREATE TABLE public.academy_checkout_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES public.profiles(id),
 plan_id text NOT NULL REFERENCES public.academy_subscription_plans(id),
 cycle text NOT NULL CHECK(cycle IN ('monthly','annual')),
 amount_cents integer NOT NULL CHECK(amount_cents>=0),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX checkout_one_pending_plan ON public.academy_checkout_requests(user_id,plan_id,cycle) WHERE status='pending';
ALTER TABLE public.academy_subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academy_checkout_requests ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON public.academy_subscription_plans TO authenticated;
GRANT SELECT ON public.academy_subscriptions,public.academy_checkout_requests TO authenticated;
GRANT ALL ON public.academy_subscription_plans,public.academy_subscriptions,public.academy_checkout_requests TO service_role;
CREATE POLICY subscription_plan_read ON public.academy_subscription_plans FOR SELECT TO authenticated USING(enabled OR public.has_role(auth.uid(),'admin') OR EXISTS(SELECT 1 FROM public.academy_subscriptions s WHERE s.user_id=auth.uid() AND s.plan_id=id));
CREATE POLICY subscription_plan_insert ON public.academy_subscription_plans FOR INSERT TO authenticated WITH CHECK(public.has_role(auth.uid(),'admin'));
CREATE POLICY subscription_plan_update ON public.academy_subscription_plans FOR UPDATE TO authenticated USING(public.has_role(auth.uid(),'admin')) WITH CHECK(public.has_role(auth.uid(),'admin'));
CREATE POLICY subscription_read ON public.academy_subscriptions FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.has_role(auth.uid(),'admin'));
CREATE POLICY checkout_read ON public.academy_checkout_requests FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.has_role(auth.uid(),'admin'));

-- Privileged writes are isolated, validate the caller and never accept a client price/status.
CREATE FUNCTION private.begin_academy_subscription(plan_key text,billing_cycle text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); selected public.academy_subscription_plans; existing public.academy_subscriptions; checkout public.academy_checkout_requests;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=actor AND role='aluno') OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=actor AND role IN ('admin','professor')) THEN RAISE EXCEPTION 'Acesso exclusivo do aluno'; END IF;
 IF billing_cycle NOT IN ('monthly','annual') THEN RAISE EXCEPTION 'Periodicidade inválida'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,72));
 SELECT * INTO selected FROM public.academy_subscription_plans WHERE id=plan_key AND enabled;
 IF NOT FOUND THEN RAISE EXCEPTION 'Plano indisponível'; END IF;
 SELECT * INTO existing FROM public.academy_subscriptions WHERE user_id=actor FOR UPDATE;
 IF existing.status IN ('trialing','active') AND existing.current_period_end>now() THEN
  IF existing.plan_id<>plan_key OR existing.cycle<>billing_cycle THEN RAISE EXCEPTION 'Você já possui um plano em andamento. Aguarde o encerramento para mudar de plano.'; END IF;
  RETURN jsonb_build_object('kind','current','subscription',to_jsonb(existing));
 END IF;
 IF existing.user_id IS NULL THEN
  INSERT INTO public.academy_subscriptions(user_id,plan_id,cycle,status,current_period_start,current_period_end,trial_used_at,monthly_live)
  VALUES(actor,plan_key,billing_cycle,'trialing',now(),now()+interval '7 days',now(),selected.monthly_live) RETURNING * INTO existing;
  RETURN jsonb_build_object('kind','trial','subscription',to_jsonb(existing));
 END IF;
 INSERT INTO public.academy_checkout_requests(user_id,plan_id,cycle,amount_cents)
 VALUES(actor,plan_key,billing_cycle,CASE WHEN billing_cycle='annual' THEN selected.annual_cents ELSE selected.monthly_cents END)
 ON CONFLICT(user_id,plan_id,cycle) WHERE status='pending' DO UPDATE SET amount_cents=EXCLUDED.amount_cents
 RETURNING * INTO checkout;
 RETURN jsonb_build_object('kind','payment_pending','checkout_id',checkout.id);
END $$;
REVOKE ALL ON FUNCTION private.begin_academy_subscription(text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.begin_academy_subscription(text,text) TO authenticated;
CREATE FUNCTION public.begin_academy_subscription(plan_key text,billing_cycle text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.begin_academy_subscription(plan_key,billing_cycle) $$;
REVOKE ALL ON FUNCTION public.begin_academy_subscription(text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.begin_academy_subscription(text,text) TO authenticated;

ALTER TABLE public.bookings ADD COLUMN subscription_month date;
UPDATE public.bookings SET subscription_month=date_trunc('month',created_at AT TIME ZONE 'America/Sao_Paulo')::date;
-- Student lock serializes reservations across distinct rooms; capacity retains its existing room lock.
CREATE FUNCTION private.enforce_subscription_quota() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE sub public.academy_subscriptions; label text; lesson_day date; lesson_time text; lesson_at timestamptz; used integer;
BEGIN
 IF auth.uid() IS NULL OR NEW.student_key<>auth.uid()::text THEN RAISE EXCEPTION 'Conta inválida'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.student_key,72));
 SELECT * INTO sub FROM public.academy_subscriptions WHERE user_id=auth.uid();
 -- Legacy accounts retain enrollment access until migrated to a subscription.
 IF NOT FOUND THEN NEW.subscription_month:=date_trunc('month',current_date)::date; RETURN NEW; END IF;
 IF sub.status NOT IN ('trialing','active') OR sub.current_period_start>now() OR sub.current_period_end<=now() THEN RAISE EXCEPTION 'Seu plano expirou. Renove para agendar aulas.'; END IF;
 SELECT date_label,time INTO label,lesson_time FROM public.rooms WHERE id=NEW.room_id;
 lesson_day:=CASE WHEN label ~ '^\d{4}-\d{2}-\d{2}$' THEN label::date ELSE current_date END;
 lesson_at:=(lesson_day + CASE WHEN lesson_time ~ '^\d{2}:\d{2}$' THEN lesson_time::time ELSE '00:00'::time END) AT TIME ZONE 'America/Sao_Paulo';
 IF lesson_at>=sub.current_period_end THEN RAISE EXCEPTION 'A aula está fora da vigência do plano.'; END IF;
 NEW.subscription_month:=date_trunc('month',lesson_day)::date;
 SELECT count(*) INTO used FROM public.bookings WHERE student_key=NEW.student_key AND subscription_month=NEW.subscription_month;
 IF used>=sub.monthly_live THEN RAISE EXCEPTION 'Limite de aulas ao vivo do mês atingido.'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.enforce_subscription_quota() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER enforce_subscription_quota BEFORE INSERT ON public.bookings FOR EACH ROW EXECUTE FUNCTION private.enforce_subscription_quota();
CREATE INDEX bookings_subscription_month_idx ON public.bookings(student_key,subscription_month);
-- No payment activation or automatic charge is exposed to the student. The future
-- verified gateway webhook must atomically validate its event, price and period,
-- mark the checkout paid and extend this subscription using the service role.

CREATE FUNCTION private.has_student_subscription() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM public.academy_subscriptions s WHERE s.user_id=auth.uid() AND s.status IN ('trialing','active') AND s.current_period_start<=now() AND s.current_period_end>now())
$$;
REVOKE ALL ON FUNCTION private.has_student_subscription() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.has_student_subscription() TO authenticated,service_role;
CREATE OR REPLACE FUNCTION private.can_read_academic_content(course_key text,content_owner uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND (
  (private.has_student_subscription() AND EXISTS(SELECT 1 FROM public.academy_records c WHERE c.id::text=course_key AND c.kind='courses' AND c.published AND c.owner_id=content_owner))
  OR (NOT EXISTS(SELECT 1 FROM public.academy_subscriptions WHERE user_id=auth.uid()) AND EXISTS(
   SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records c ON c.id=e.course_id AND c.kind='courses'
   WHERE e.course_id::text=course_key AND e.status='active' AND (e.student_id=auth.uid() OR e.teacher_id=auth.uid()) AND (content_owner=e.teacher_id OR content_owner=c.owner_id)))
 )
$$;
-- Subscription students see all currently offered classes, across languages.
DROP POLICY rooms_read ON public.rooms;
CREATE POLICY rooms_read ON public.rooms FOR SELECT TO authenticated USING(
 owner_id=auth.uid() OR public.has_role(auth.uid(),'admin') OR private.has_student_subscription()
 OR (NOT EXISTS(SELECT 1 FROM public.academy_subscriptions WHERE user_id=auth.uid()) AND EXISTS(
 SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records c ON c.id=e.course_id WHERE e.student_id=auth.uid() AND e.status='active' AND e.teacher_id=rooms.owner_id AND c.data->>'lang'=rooms.lang AND c.data->>'level'=rooms.level))
);
-- Subscribers may save progress for the same published content they can read.
CREATE POLICY subscription_progress_insert ON public.academy_progress FOR INSERT TO authenticated WITH CHECK(
 user_id=auth.uid() AND private.has_student_subscription() AND EXISTS(SELECT 1 FROM public.academy_records r WHERE r.id=lesson_id AND r.kind='lessons' AND r.published)
);
DROP POLICY meetings_read ON public.academy_meetings;
CREATE POLICY meetings_read ON public.academy_meetings FOR SELECT TO authenticated USING(
 public.has_role(auth.uid(),'admin') OR EXISTS(SELECT 1 FROM public.rooms r WHERE r.id=academy_meetings.room_id AND (
 r.owner_id=auth.uid() OR (r.live AND NOT r.closed AND private.notification_room_start(r.date_label,r.time)+r.duration_minutes*interval '1 minute'>now() AND (private.has_student_subscription() OR NOT EXISTS(SELECT 1 FROM public.academy_subscriptions WHERE user_id=auth.uid())) AND EXISTS(SELECT 1 FROM public.bookings b WHERE b.room_id=r.id AND b.student_key=auth.uid()::text))
 ))
);

-- A student cannot erase already-started lessons to regain monthly quota.
CREATE FUNCTION private.protect_consumed_subscription_booking() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE scheduled timestamptz; d text; t text;
BEGIN
 IF auth.uid()::text<>OLD.student_key OR public.has_role(auth.uid(),'admin') THEN RETURN OLD; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.academy_subscriptions WHERE user_id=auth.uid()) THEN RETURN OLD; END IF;
 SELECT date_label,time INTO d,t FROM public.rooms WHERE id=OLD.room_id;
 IF d ~ '^\d{4}-\d{2}-\d{2}$' THEN
  scheduled:=(d::date + CASE WHEN t ~ '^\d{2}:\d{2}$' THEN t::time ELSE '00:00'::time END) AT TIME ZONE 'America/Sao_Paulo';
  IF scheduled<=now() THEN RAISE EXCEPTION 'Uma aula já iniciada não pode ser cancelada para recuperar a cota.'; END IF;
 END IF;
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION private.protect_consumed_subscription_booking() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER protect_consumed_subscription_booking BEFORE DELETE ON public.bookings FOR EACH ROW EXECUTE FUNCTION private.protect_consumed_subscription_booking();

-- Keep the current LiveKit room guards and permit a subscriber to reserve any
-- published course assigned by the administrator. No token is minted by SQL.
CREATE OR REPLACE FUNCTION public.reserve_room_seat() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NEW.student_key<>auth.uid()::text THEN RAISE EXCEPTION 'Conta inválida'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.rooms r WHERE r.id=NEW.room_id AND
 (public.has_role(auth.uid(),'admin')
 OR (private.has_student_subscription() AND EXISTS(SELECT 1 FROM public.academy_records c WHERE c.id=r.course_id AND c.kind='courses' AND c.published AND c.owner_id=r.owner_id))
 OR (NOT EXISTS(SELECT 1 FROM public.academy_subscriptions WHERE user_id=auth.uid()) AND EXISTS(SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records c ON c.id=e.course_id
 WHERE e.student_id=auth.uid() AND e.status='active' AND e.teacher_id=r.owner_id AND (r.course_id IS NULL OR e.course_id=r.course_id) AND c.data->>'lang'=r.lang AND c.data->>'level'=r.level)))) THEN RAISE EXCEPTION 'Sala não vinculada ao seu acesso'; END IF;
 UPDATE public.rooms r SET seats=seats+1 WHERE id=NEW.room_id AND seats<capacity AND NOT closed
 AND (private.notification_room_start(date_label,time) IS NULL OR private.notification_room_start(date_label,time)+duration_minutes*interval '1 minute'>now());
 IF NOT FOUND THEN RAISE EXCEPTION 'Sala sem vagas, fechada ou encerrada'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.reserve_room_seat() FROM PUBLIC,anon,authenticated;
DROP POLICY live_sessions_read ON public.academy_live_sessions;
CREATE POLICY live_sessions_read ON public.academy_live_sessions FOR SELECT TO authenticated USING(
 teacher_id=(select auth.uid()) OR public.has_role((select auth.uid()),'admin')
 OR (EXISTS(SELECT 1 FROM public.academy_records c JOIN public.academy_records l ON l.id=academy_live_sessions.lesson_id
  WHERE c.id=academy_live_sessions.course_id AND c.published AND l.published)
 AND (private.has_student_subscription() OR (NOT EXISTS(SELECT 1 FROM public.academy_subscriptions WHERE user_id=auth.uid())
 AND EXISTS(SELECT 1 FROM public.academy_enrollments e WHERE e.student_id=auth.uid() AND e.teacher_id=academy_live_sessions.teacher_id AND e.course_id=academy_live_sessions.course_id AND e.status IN ('active','completed')))))
);
;
