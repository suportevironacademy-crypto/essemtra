-- Supabase may install this event trigger outside app migrations.
-- It is an internal DDL hook, never a browser RPC.
DO $$
BEGIN
 IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
  REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC,anon,authenticated;
 END IF;
END $$;
;
