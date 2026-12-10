-- Members could read the org's Google access and refresh tokens straight from the table.
-- Only edge functions (service role) need them; the app reads connection status only.
REVOKE SELECT ON public.google_oauth_tokens FROM anon, authenticated;
GRANT SELECT (id, organization_id, connected_by_user_id, token_expires_at, scopes, google_email, google_name,
  drive_folder_id, is_valid, last_used_at, created_at, updated_at, last_risc_event)
  ON public.google_oauth_tokens TO authenticated;
