-- The public contact form is limited per IP like the signing pages, and carrier lookups per user.
ALTER TABLE public.auth_rate_limits DROP CONSTRAINT IF EXISTS auth_rate_limits_attempt_type_check;
ALTER TABLE public.auth_rate_limits ADD CONSTRAINT auth_rate_limits_attempt_type_check CHECK (attempt_type = ANY (ARRAY[
  'login', 'otp', 'password_reset', 'signup', 'signing-get', 'signing-submit', 'signing-view', 'contact-us', 'track-detect']));
ALTER TABLE public.auth_rate_limits DROP CONSTRAINT IF EXISTS auth_rate_limits_identifier_type_check;
ALTER TABLE public.auth_rate_limits ADD CONSTRAINT auth_rate_limits_identifier_type_check CHECK (identifier_type = ANY (ARRAY['email', 'ip', 'user']));
