-- Narrow who can call the RPCs the app does use. Functions the sign-in, sign-up and invite pages call
-- before anyone is signed in keep anon access on purpose; the linter will keep listing those.
DO $$
DECLARE
  -- Only edge functions call these, with the service role.
  server_only text[] := ARRAY[
    'accept_quote_signature', 'apply_tracking_update', 'check_due_notifications',
    'mark_scheduled_notifications_sent', 'shipments_due_for_tracking', 'record_auth_attempt'
  ];
  -- Called from the app only after sign-in.
  signed_in_only text[] := ARRAY[
    'accept_proposal_file_difference', 'admin_ai_costs', 'allocate_document_number', 'auto_join_pending_invite',
    'check_org_creation_rate_limit', 'complete_site_visit', 'create_org_with_owner', 'create_receipt_with_lines',
    'create_shipment_with_lines', 'create_site_visit_with_lines', 'decide_ai_action', 'find_or_create_customer',
    'finish_change_order', 'get_remaining_org_creations', 'has_pending_signup_invite', 'list_ai_activity',
    'log_org_creation_attempt', 'mark_manual_delivery', 'proposal_ai_history', 'record_quote_send',
    'search_knowledge', 'start_change_order', 'transfer_ownership', 'user_has_admin_role_in_org'
  ];
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig, p.proname
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname = ANY (server_only || signed_in_only)
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f.sig);
    IF f.proname = ANY (server_only) THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', f.sig);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
    END IF;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $$;
