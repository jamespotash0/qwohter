-- Signed-in RPCs that trusted a user id or email from the browser now use the caller's own.
-- Same signatures, so the app's calls don't change. The service role (no auth.uid()) keeps working.

-- Was: any signed-in user could pass someone else's invited email and join that company.
CREATE OR REPLACE FUNCTION public.auto_join_pending_invite(p_user_id uuid, p_user_email text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_invite invite_tokens%ROWTYPE;
  v_org_name text;
  v_membership_id uuid;
  v_user_id uuid := coalesce(auth.uid(), p_user_id);
  v_email text;
BEGIN
  IF auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only join with your own account.';
  END IF;
  -- The account's verified email, not the one passed in.
  SELECT email INTO v_email FROM auth.users WHERE id = v_user_id;

  SELECT * INTO v_invite
  FROM invite_tokens
  WHERE lower(email) = lower(v_email)
    AND is_used = false
    AND revoked_at IS NULL
    AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_invite IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT name INTO v_org_name FROM organizations WHERE id = v_invite.organization_id;

  IF EXISTS (
    SELECT 1 FROM memberships WHERE user_id = v_user_id AND organization_id = v_invite.organization_id
  ) THEN
    UPDATE invite_tokens SET is_used = true, updated_at = now() WHERE id = v_invite.id;
    RETURN jsonb_build_object('found', true, 'already_member', true, 'organization_name', v_org_name);
  END IF;

  INSERT INTO memberships (user_id, organization_id, role, status, join_type, invited_by, joined_at)
  VALUES (v_user_id, v_invite.organization_id, v_invite.role, 'Active', 'Invited', v_invite.created_by, now())
  RETURNING id INTO v_membership_id;

  UPDATE invite_tokens SET is_used = true, updated_at = now() WHERE id = v_invite.id;

  RETURN jsonb_build_object(
    'found', true,
    'joined', true,
    'organization_id', v_invite.organization_id,
    'organization_name', v_org_name,
    'membership_id', v_membership_id,
    'role', v_invite.role
  );
END;
$$;

-- Was: anyone could log "Success" rows for another user and use up their daily org limit.
CREATE OR REPLACE FUNCTION public.log_org_creation_attempt(
  p_user_id uuid, p_status text, p_ip_address text DEFAULT NULL::text, p_error_message text DEFAULT NULL::text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_log_id uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only log your own attempts.';
  END IF;
  IF p_status NOT IN ('Success', 'Failed', 'Rate_Limited') THEN
    RAISE EXCEPTION 'Invalid status: %. Must be Success, Failed, or Rate_Limited', p_status;
  END IF;

  INSERT INTO organization_creation_log (user_id, timestamp, ip_address, status, error_message)
  VALUES (p_user_id, now(), p_ip_address, p_status, p_error_message)
  RETURNING id INTO v_log_id;

  RETURN v_log_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_remaining_org_creations(p_user_id uuid)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_used int;
BEGIN
  IF auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only check your own limit.';
  END IF;
  SELECT count(*) INTO v_used
  FROM organization_creation_log
  WHERE user_id = p_user_id AND timestamp >= now() - interval '24 hours' AND status = 'Success';
  RETURN greatest(0, 3 - v_used);
END;
$$;

-- Only the caller check is new; the body is unchanged.
CREATE OR REPLACE FUNCTION public.check_org_creation_rate_limit(p_user_id uuid, p_ip_address inet DEFAULT NULL::inet)
RETURNS TABLE(allowed boolean, user_attempts_used integer, ip_attempts_used integer, user_reset_at timestamp with time zone, ip_reset_at timestamp with time zone, reason text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_one_day_ago timestamptz := now() - interval '24 hours';
  v_one_hour_ago timestamptz := now() - interval '1 hour';
  v_user_attempts int;
  v_ip_attempts int := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only check your own limit.';
  END IF;

  SELECT count(*) INTO v_user_attempts
  FROM organization_creation_log
  WHERE user_id = p_user_id AND timestamp >= v_one_day_ago AND status = 'Success';

  IF v_user_attempts >= 3 THEN
    RETURN QUERY SELECT false, v_user_attempts, 0, v_one_day_ago + interval '24 hours', now(),
      'Maximum 3 organizations per day limit reached';
    RETURN;
  END IF;

  IF p_ip_address IS NOT NULL THEN
    SELECT count(*) INTO v_ip_attempts
    FROM organization_creation_log
    WHERE ip_address = p_ip_address::text AND timestamp >= v_one_hour_ago;

    IF v_ip_attempts >= 10 THEN
      RETURN QUERY SELECT false, v_user_attempts, v_ip_attempts, v_one_day_ago + interval '24 hours',
        v_one_hour_ago + interval '1 hour', 'Too many creation attempts from this network';
      RETURN;
    END IF;
  END IF;

  RETURN QUERY SELECT true, v_user_attempts, v_ip_attempts, v_one_day_ago + interval '24 hours',
    v_one_hour_ago + interval '1 hour', 'Allowed';
END;
$$;

-- Nothing calls this; the app uses validate_invite_token_with_error.
REVOKE EXECUTE ON FUNCTION public.validate_invite_token(text) FROM PUBLIC, anon, authenticated;
