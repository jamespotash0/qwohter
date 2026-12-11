-- Tables nothing reads any more. No CASCADE: any dependency we missed fails loudly.

-- Forms were removed from the app on 2026-12-10. Drop the proposals FK first: it is ON DELETE CASCADE.
ALTER TABLE public.proposals DROP CONSTRAINT IF EXISTS proposals_form_id_fkey;
DROP TABLE IF EXISTS public.forms;

-- Manufacturer profiles: auto-created names whose aliases and notes no screen could fill.
-- Deploy bid-ingest without them first, or uploads fail writing manufacturer_profile_id.
ALTER TABLE public.proposal_files DROP COLUMN IF EXISTS manufacturer_profile_id;
DROP TABLE IF EXISTS public.manufacturer_profiles;

-- Org creation log: its limit was replaced by one-time signup invites (20261212300000) and nothing writes to it.
-- cleanup_organization_creation_log stays: it skips a missing table, and the nightly cleanup calls it.
DROP FUNCTION IF EXISTS public.check_org_creation_rate_limit(uuid, inet);
DROP FUNCTION IF EXISTS public.get_remaining_org_creations(uuid);
DROP FUNCTION IF EXISTS public.log_org_creation_attempt(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.attempt_org_creation(uuid, text);
DROP TABLE IF EXISTS public.organization_creation_log;
