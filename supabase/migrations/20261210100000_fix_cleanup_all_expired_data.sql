-- cleanup_expired_onboarding and cleanup_unverified_profiles return void; SELECT INTO an INT failed on ''.
CREATE OR REPLACE FUNCTION "public"."cleanup_all_expired_data"() RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  v_invite_tokens_deleted INT := 0;
  v_invite_attempts_deleted INT := 0;
  v_creation_log_deleted INT := 0;
  v_onboarding_deleted INT := 0;
  v_profiles_deleted INT := 0;
  v_auth_rate_limits_deleted INT := 0;
  v_result JSONB;
BEGIN
  SELECT cleanup_invite_tokens() INTO v_invite_tokens_deleted;
  SELECT cleanup_invite_token_attempts() INTO v_invite_attempts_deleted;
  SELECT cleanup_organization_creation_log() INTO v_creation_log_deleted;
  PERFORM cleanup_expired_onboarding();
  PERFORM cleanup_unverified_profiles();
  SELECT cleanup_auth_rate_limits() INTO v_auth_rate_limits_deleted;

  v_result := jsonb_build_object(
    'invite_tokens_deleted', v_invite_tokens_deleted,
    'invite_attempts_deleted', v_invite_attempts_deleted,
    'creation_log_deleted', v_creation_log_deleted,
    'onboarding_deleted', v_onboarding_deleted,
    'profiles_deleted', v_profiles_deleted,
    'auth_rate_limits_deleted', v_auth_rate_limits_deleted,
    'total_deleted', v_invite_tokens_deleted + v_invite_attempts_deleted + v_creation_log_deleted + v_onboarding_deleted + v_profiles_deleted + v_auth_rate_limits_deleted,
    'cleaned_at', NOW()
  );

  IF (v_result->>'total_deleted')::INT > 0 THEN
    RAISE NOTICE 'Cleanup complete: %', v_result;
  END IF;

  RETURN v_result;
END;
$$;

-- Deletes auth.users; cron runs as postgres, so no client role needs it.
REVOKE ALL ON FUNCTION "public"."cleanup_all_expired_data"() FROM "authenticated";
