-- New choices require confirmed payment; existing access periods are preserved.
CREATE OR REPLACE FUNCTION private.begin_academy_subscription(plan_key text,billing_cycle text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); selected public.academy_subscription_plans; existing public.academy_subscriptions; checkout public.academy_checkout_requests;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=actor AND role='aluno') OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=actor AND role IN ('admin','professor')) THEN RAISE EXCEPTION 'Acesso exclusivo do aluno'; END IF;
 IF billing_cycle IS NULL OR billing_cycle NOT IN ('monthly','annual') THEN RAISE EXCEPTION 'Periodicidade inválida'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,72));
 SELECT * INTO selected FROM public.academy_subscription_plans WHERE id=plan_key AND enabled;
 IF NOT FOUND THEN RAISE EXCEPTION 'Plano indisponível'; END IF;
 SELECT * INTO existing FROM public.academy_subscriptions WHERE user_id=actor FOR UPDATE;
 IF existing.status IN ('trialing','active') AND existing.current_period_end>now() THEN
  IF existing.plan_id<>plan_key OR existing.cycle<>billing_cycle THEN RAISE EXCEPTION 'Você já possui um plano em andamento. Aguarde o encerramento para mudar de plano.'; END IF;
  RETURN jsonb_build_object('kind','current','subscription',to_jsonb(existing));
 END IF;
 INSERT INTO public.academy_checkout_requests(user_id,plan_id,cycle,amount_cents)
 VALUES(actor,plan_key,billing_cycle,CASE WHEN billing_cycle='annual' THEN selected.annual_cents ELSE selected.monthly_cents END)
 ON CONFLICT(user_id,plan_id,cycle) WHERE status='pending' DO UPDATE SET amount_cents=EXCLUDED.amount_cents
 RETURNING * INTO checkout;
 RETURN jsonb_build_object('kind','payment_pending','checkout_id',checkout.id);
END $$;
REVOKE ALL ON FUNCTION private.begin_academy_subscription(text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.begin_academy_subscription(text,text) TO authenticated;
;
