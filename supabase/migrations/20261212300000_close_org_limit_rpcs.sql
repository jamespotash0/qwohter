-- The org-creation limit ran in the browser, so it was easy to skip; create_org_with_owner
-- now spends a one-time signup invite instead. email_is_registered is only needed before sign-in.
REVOKE EXECUTE ON FUNCTION public.check_org_creation_rate_limit(uuid, inet) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_remaining_org_creations(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.log_org_creation_attempt(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.email_is_registered(text) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.email_is_registered(text) TO anon, service_role;
