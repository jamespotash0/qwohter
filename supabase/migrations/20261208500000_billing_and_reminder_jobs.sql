-- Scheduled calls to edge functions find the project in the vault, never in a hard-coded address.
-- Needs vault secrets edge_functions_base_url (https://<ref>.supabase.co/functions/v1) and service_role_key.
-- Without them each run warns and does nothing. Safe to run twice.

CREATE OR REPLACE FUNCTION public.invoke_edge_function(p_name text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE base text; key text;
BEGIN
  SELECT decrypted_secret INTO base FROM vault.decrypted_secrets WHERE name = 'edge_functions_base_url' LIMIT 1;
  SELECT decrypted_secret INTO key FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1;
  IF base IS NULL OR key IS NULL THEN
    RAISE WARNING '% not called: edge_functions_base_url or service_role_key missing from the vault', p_name;
    RETURN;
  END IF;
  PERFORM net.http_post(url := rtrim(base, '/') || '/' || p_name,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || key),
    body := '{"source": "pg_cron"}'::jsonb);
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '% not called: %', p_name, SQLERRM;
END $$;
REVOKE ALL ON FUNCTION public.invoke_edge_function(text) FROM PUBLIC, anon, authenticated;

-- Was a hard-coded address of an old project, so reminders never reached this one.
CREATE OR REPLACE FUNCTION public.invoke_signature_reminders_edge_function() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.invoke_edge_function('signature-reminders') $$;

-- The safety net behind manage-seats: any company whose seat count changed is brought in line with Stripe.
SELECT cron.unschedule('sync-stripe-quantities') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'sync-stripe-quantities');
SELECT cron.schedule('sync-stripe-quantities', '15 * * * *', $$SELECT public.invoke_edge_function('sync-stripe-quantities')$$);
