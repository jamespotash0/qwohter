-- Proposal engine: per-org kit (rules, locked legal text, sample proposals) and versioned AI-written documents.
-- See docs/plans/PROPOSAL_ENGINE_PLAN.md.

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS proposal_engine_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.organizations.proposal_engine_enabled IS
  'Use the AI proposal engine instead of Google Docs for this organization.';

-- =====================================================
-- proposal_kits: one per org
-- =====================================================
CREATE TABLE IF NOT EXISTS public.proposal_kits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL UNIQUE REFERENCES public.organizations(id) ON DELETE CASCADE,
  rules_md text NOT NULL DEFAULT '',
  -- Legal text the model places by name ({{block:terms}}) but never writes.
  locked_blocks jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- =====================================================
-- proposal_kit_samples: past proposals the engine imitates
-- =====================================================
CREATE TABLE IF NOT EXISTS public.proposal_kit_samples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  filename text NOT NULL,
  mime text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS proposal_kit_samples_org_idx ON public.proposal_kit_samples (organization_id);

-- =====================================================
-- proposal_versions: every generated version (proposal_documents is the attachments table)
-- =====================================================
CREATE TABLE IF NOT EXISTS public.proposal_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  version integer NOT NULL,
  template_html text NOT NULL,
  view_snapshot jsonb NOT NULL,
  source text NOT NULL CHECK (source IN ('draft', 'patch', 'refill')),
  instruction text,
  -- This proposal's own edits to locked blocks: {name: {html, reason}}. The kit's text is untouched.
  locked_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  model text,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cost_usd numeric(10, 5) NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Two generations racing on one proposal: the second insert fails and the caller retries.
  UNIQUE (proposal_id, version)
);
CREATE INDEX IF NOT EXISTS proposal_versions_org_created_idx ON public.proposal_versions (organization_id, created_at);

-- =====================================================
-- proposal_ai_usage: one row per model call, including failed and refused calls
-- =====================================================
CREATE TABLE IF NOT EXISTS public.proposal_ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  proposal_id uuid REFERENCES public.proposals(id) ON DELETE SET NULL,
  model text NOT NULL,
  input_tokens integer NOT NULL CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL CHECK (output_tokens >= 0),
  cost_usd numeric(10, 5) NOT NULL CHECK (cost_usd >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS proposal_ai_usage_org_created_idx ON public.proposal_ai_usage (organization_id, created_at);

-- Spend comes from every call, not only saved versions, so failures count against the budget.
CREATE OR REPLACE VIEW public.proposal_ai_spend_monthly
WITH (security_invoker = true) AS
SELECT organization_id, date_trunc('month', created_at) AS month, sum(cost_usd) AS cost_usd
FROM public.proposal_ai_usage
GROUP BY organization_id, date_trunc('month', created_at);

-- =====================================================
-- RLS
-- =====================================================
ALTER TABLE public.proposal_kits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_kit_samples ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_ai_usage ENABLE ROW LEVEL SECURITY;

-- Read-only for members; the proposal-engine function (service role) is the only writer.
DROP POLICY IF EXISTS "Members can view proposal AI usage" ON public.proposal_ai_usage;
CREATE POLICY "Members can view proposal AI usage"
  ON public.proposal_ai_usage FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can view proposal kits" ON public.proposal_kits;
CREATE POLICY "Members can view proposal kits"
  ON public.proposal_kits FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Admin can manage proposal kits" ON public.proposal_kits;
CREATE POLICY "Admin can manage proposal kits"
  ON public.proposal_kits FOR ALL TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]))
  WITH CHECK (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]));

DROP POLICY IF EXISTS "Members can view proposal kit samples" ON public.proposal_kit_samples;
CREATE POLICY "Members can view proposal kit samples"
  ON public.proposal_kit_samples FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Admin can manage proposal kit samples" ON public.proposal_kit_samples;
CREATE POLICY "Admin can manage proposal kit samples"
  ON public.proposal_kit_samples FOR ALL TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]))
  WITH CHECK (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]));

DROP POLICY IF EXISTS "Members can view proposal versions" ON public.proposal_versions;
CREATE POLICY "Members can view proposal versions"
  ON public.proposal_versions FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

-- No INSERT or UPDATE policy: only the proposal-engine function (service role) writes versions, after
-- validating them. A member-writable row could carry unvalidated HTML to every viewer in the org.

DROP POLICY IF EXISTS "Admin can delete proposal versions" ON public.proposal_versions;
CREATE POLICY "Admin can delete proposal versions"
  ON public.proposal_versions FOR DELETE TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]));

-- =====================================================
-- Storage: proposal-kit-samples, folder per org ({org_id}/filename)
-- =====================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('proposal-kit-samples', 'proposal-kit-samples', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Members can view proposal kit sample files" ON storage.objects;
CREATE POLICY "Members can view proposal kit sample files"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'proposal-kit-samples'
    AND public.is_active_member((SELECT auth.uid()), ((storage.foldername(name))[1])::uuid));

DROP POLICY IF EXISTS "Admins can upload proposal kit sample files" ON storage.objects;
CREATE POLICY "Admins can upload proposal kit sample files"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'proposal-kit-samples'
    AND public.is_org_folder_admin((SELECT auth.uid()), (storage.foldername(name))[1]));

DROP POLICY IF EXISTS "Admins can update proposal kit sample files" ON storage.objects;
CREATE POLICY "Admins can update proposal kit sample files"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'proposal-kit-samples'
    AND public.is_org_folder_admin((SELECT auth.uid()), (storage.foldername(name))[1]));

DROP POLICY IF EXISTS "Admins can delete proposal kit sample files" ON storage.objects;
CREATE POLICY "Admins can delete proposal kit sample files"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'proposal-kit-samples'
    AND public.is_org_folder_admin((SELECT auth.uid()), (storage.foldername(name))[1]));
