-- The notification job hard-coded a project address and fell back to calling without a key.
-- check-due-notifications now requires the service role key, which invoke_edge_function sends.
CREATE OR REPLACE FUNCTION public.invoke_notification_email_edge_function() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT public.invoke_edge_function('check-due-notifications') $$;
