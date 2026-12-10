-- Signed-out visitors can call only the SECURITY DEFINER functions the sign-up and invite pages need.
-- Trigger functions lose app access entirely: Postgres doesn't check EXECUTE when a trigger fires.
-- Signed-in access to everything else is left as it was.
DO $$
DECLARE
  before_sign_in text[] := ARRAY[
    'email_is_registered', 'validate_signup_invite', 'validate_invite_token_with_error',
    'check_invite_rate_limit', 'log_invite_attempt'
  ];
  f record;
  signed_in boolean;
BEGIN
  FOR f IN
    SELECT p.oid, p.oid::regprocedure AS sig, p.proname, p.prorettype = 'trigger'::regtype AS is_trigger
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND p.prokind = 'f'
      AND NOT (p.proname = ANY (before_sign_in))
  LOOP
    signed_in := has_function_privilege('authenticated', f.oid, 'EXECUTE');
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f.sig);
    IF f.is_trigger THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', f.sig);
    ELSIF signed_in THEN
      -- It may have come only through PUBLIC.
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
    END IF;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $$;
