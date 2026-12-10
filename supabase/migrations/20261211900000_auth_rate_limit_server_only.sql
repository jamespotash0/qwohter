-- The sign-in page no longer counts failed logins or codes itself: anyone could call these with
-- someone else's email and lock them out. Supabase Auth limits attempts per IP instead.
-- check_auth_rate_limit stays for edge functions, which call it with the service role.
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('check_login_rate_limit', 'record_failed_login', 'check_otp_rate_limit',
                        'record_failed_otp', 'clear_auth_rate_limit', 'check_auth_rate_limit')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $$;
