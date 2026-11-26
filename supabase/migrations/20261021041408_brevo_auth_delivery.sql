-- Non-secret deployment state. Only trusted server operations can read/update it.
CREATE TABLE private.brevo_delivery_state (
 id boolean PRIMARY KEY DEFAULT true CHECK (id),
 hook_installed boolean NOT NULL DEFAULT false,
 hook_enabled boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.brevo_delivery_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.brevo_delivery_state FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA private TO service_role;
GRANT SELECT,INSERT,UPDATE ON private.brevo_delivery_state TO service_role;
CREATE FUNCTION public.vyron_brevo_delivery_status(new_installed boolean DEFAULT NULL,new_enabled boolean DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE state jsonb;
BEGIN
 IF new_enabled IS TRUE AND NOT (public.vyron_brevo_credential('status')->>'configured')::boolean THEN
  RAISE EXCEPTION 'Configure a API Brevo antes de ativar o envio';
 END IF;
 IF new_installed IS NOT NULL OR new_enabled IS NOT NULL THEN
  INSERT INTO private.brevo_delivery_state(id,hook_installed,hook_enabled)
   VALUES(true,coalesce(new_installed,false),coalesce(new_enabled,false))
  ON CONFLICT(id) DO UPDATE SET
   hook_installed=coalesce(new_installed,brevo_delivery_state.hook_installed),
   hook_enabled=coalesce(new_enabled,brevo_delivery_state.hook_enabled),updated_at=now();
 END IF;
 SELECT jsonb_build_object('prepared',hook_installed,'enabled',hook_enabled)
  INTO state FROM private.brevo_delivery_state WHERE id=true;
 RETURN coalesce(state,'{"prepared":false,"enabled":false}'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.vyron_brevo_delivery_status(boolean,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vyron_brevo_delivery_status(boolean,boolean) TO service_role;
