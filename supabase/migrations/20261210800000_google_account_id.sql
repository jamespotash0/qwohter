-- Google's security events name the account by its id (sub), often without an email.
ALTER TABLE public.google_oauth_tokens ADD COLUMN IF NOT EXISTS google_sub text;
CREATE INDEX IF NOT EXISTS google_oauth_tokens_google_sub ON public.google_oauth_tokens (google_sub);
