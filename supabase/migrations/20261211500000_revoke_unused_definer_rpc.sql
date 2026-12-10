-- SECURITY DEFINER functions the app never calls by name stop being callable through /rest/v1/rpc.
-- Kept: names the app or edge functions call (listed), and anything a signed-in user's own
-- queries reach: RLS policies, views, column defaults and checks, and SECURITY INVOKER functions.
DO $$
DECLARE
  called text[] := ARRAY[
    'accept_proposal_file_difference', 'accept_quote_signature', 'admin_ai_costs', 'allocate_document_number', 
    'apply_tracking_update', 'auto_join_pending_invite', 'check_auth_rate_limit', 'check_due_notifications', 
    'check_invite_rate_limit', 'check_login_rate_limit', 'check_org_creation_rate_limit', 'check_otp_rate_limit', 
    'clear_auth_rate_limit', 'complete_site_visit', 'create_org_with_owner', 'create_receipt_with_lines', 
    'create_shipment_with_lines', 'create_site_visit_with_lines', 'decide_ai_action', 'email_is_registered', 
    'find_or_create_customer', 'finish_change_order', 'get_remaining_org_creations', 'has_pending_signup_invite', 
    'list_ai_activity', 'log_invite_attempt', 'log_org_creation_attempt', 'mark_manual_delivery', 
    'mark_scheduled_notifications_sent', 'proposal_ai_history', 'record_auth_attempt', 'record_failed_login', 
    'record_failed_otp', 'record_quote_send', 'search_knowledge', 'shipments_due_for_tracking', 
    'start_change_order', 'transfer_ownership', 'user_has_admin_role_in_org', 'validate_invite_token_with_error', 
    'validate_signup_invite'
  ];
  f record;
  revoked text[] := '{}';
BEGIN
  FOR f IN
    SELECT p.oid, p.proname, p.oid::regprocedure AS sig
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prosecdef
      AND p.prokind = 'f'
      AND p.prorettype <> 'trigger'::regtype
      AND NOT (p.proname = ANY (called))
  LOOP
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM pg_policies pol
      WHERE coalesce(pol.qual, '') || ' ' || coalesce(pol.with_check, '') ~ ('\m' || f.proname || '\M')
    ) OR EXISTS (
      SELECT 1 FROM pg_views v
      WHERE v.schemaname NOT IN ('pg_catalog', 'information_schema') AND v.definition ~ ('\m' || f.proname || '\M')
    ) OR EXISTS (
      SELECT 1 FROM pg_attrdef d WHERE pg_get_expr(d.adbin, d.adrelid) ~ ('\m' || f.proname || '\M')
    ) OR EXISTS (
      SELECT 1 FROM pg_constraint c WHERE c.contype = 'c' AND pg_get_constraintdef(c.oid) ~ ('\m' || f.proname || '\M')
    ) OR EXISTS (
      SELECT 1 FROM pg_proc q
      WHERE NOT q.prosecdef AND q.prokind = 'f' AND q.oid <> f.oid
        AND q.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
        AND coalesce(q.prosrc, '') ~ ('\m' || f.proname || '\M')
    );

    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    revoked := revoked || f.sig::text;
  END LOOP;

  RAISE NOTICE 'Revoked from anon/authenticated (%): %', coalesce(array_length(revoked, 1), 0), array_to_string(revoked, ', ');
END $$;
