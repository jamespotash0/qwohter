-- A signup invite is spent by its link's token, whatever email signs up. The invite's
-- email is only where the link was sent. No token (e.g. a lost tab) falls back to email.

DROP FUNCTION IF EXISTS public.create_org_with_owner(text, text, text, uuid, text);

CREATE OR REPLACE FUNCTION public.create_org_with_owner(
  org_name text,
  found_via text DEFAULT NULL::text,
  industry text DEFAULT NULL::text,
  owner_id uuid DEFAULT auth.uid(),
  org_prefix text DEFAULT NULL::text,
  invite_token text DEFAULT NULL::text
) RETURNS TABLE(org_id uuid)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  new_org_id uuid;
  computed_prefix text;
  cleaned_name text;
  words text[];
  invite_id uuid;
BEGIN
  IF auth.uid() IS NULL OR owner_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only create an organization for yourself.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_super_admin) THEN
    SELECT si.id INTO invite_id
    FROM signup_invites si
    WHERE NOT si.is_used
      AND si.revoked_at IS NULL
      AND si.expires_at > now()
      AND (
        si.token = nullif(trim(invite_token), '')
        OR (nullif(trim(invite_token), '') IS NULL
            AND lower(si.email) = (SELECT lower(email) FROM auth.users WHERE id = auth.uid()))
      )
    ORDER BY si.created_at DESC
    LIMIT 1
    FOR UPDATE OF si;

    IF invite_id IS NULL THEN
      RAISE EXCEPTION 'No invitation found. Open your invitation link, then sign in.';
    END IF;

    UPDATE signup_invites
    SET is_used = true, used_at = now(), used_by_user_id = auth.uid(), updated_at = now()
    WHERE id = invite_id;
  END IF;

  IF org_prefix IS NULL OR org_prefix = '' THEN
    cleaned_name := regexp_replace(
      regexp_replace(upper(trim(org_name)), '[-_]', ' ', 'g'),
      '[^A-Z ]', '', 'g'
    );
    words := regexp_split_to_array(trim(cleaned_name), '\s+');

    IF array_length(words, 1) = 1 THEN
      computed_prefix := LEFT(regexp_replace(upper(trim(org_name)), '[^A-Z]', '', 'g'), 3);
    ELSIF array_length(words, 1) > 1 THEN
      computed_prefix :=
        COALESCE(LEFT(words[1], 1), '') ||
        COALESCE(LEFT(words[2], 1), '') ||
        COALESCE(LEFT(words[3], 1), '');
    END IF;

    IF computed_prefix IS NULL OR computed_prefix = '' THEN
      computed_prefix := 'TSK';
    END IF;
  ELSE
    computed_prefix := UPPER(org_prefix);
  END IF;

  INSERT INTO organizations (name, industry, found_via, org_prefix, created_at, updated_at)
  VALUES (org_name, industry, found_via, computed_prefix, now(), now())
  RETURNING id INTO new_org_id;

  INSERT INTO memberships (user_id, organization_id, role, status, join_type, joined_at, created_at, updated_at)
  VALUES (owner_id, new_org_id, 'Owner', 'Active', 'Direct', now(), now(), now());

  RETURN QUERY SELECT new_org_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_org_with_owner(text, text, text, uuid, text, text) TO authenticated, service_role;
