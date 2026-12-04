-- Proposal quoting: quote files, variations, lines, versions and chat on the existing proposals table,
-- plus manufacturer profiles and product-type packs. Design spec §9. Money is bigint cents.
-- Additive only: proposals gains columns; legacy rows have no children here.

ALTER TABLE public.proposals
  ADD COLUMN IF NOT EXISTS contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS due_date date,
  ADD COLUMN IF NOT EXISTS current_version_id uuid,
  ADD COLUMN IF NOT EXISTS won_variation_id uuid,
  -- Which flow owns the row. proposal_source stays the legacy lead source ("Website", "Referral").
  ADD COLUMN IF NOT EXISTS flow text NOT NULL DEFAULT 'legacy' CHECK (flow IN ('legacy', 'quote'));

CREATE TABLE IF NOT EXISTS public.manufacturer_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  aliases text[] NOT NULL DEFAULT '{}',
  product_types text[] NOT NULL DEFAULT '{}',
  sheet_mappings jsonb NOT NULL DEFAULT '{}'::jsonb,
  extraction_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS manufacturer_profiles_org_name_key
  ON public.manufacturer_profiles (organization_id, lower(name));

CREATE TABLE IF NOT EXISTS public.product_type_packs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE, -- NULL = system pack
  key text NOT NULL,
  name text NOT NULL,
  csi_sections text[] NOT NULL DEFAULT '{}',
  keywords text[] NOT NULL DEFAULT '{}',
  labor_methods jsonb NOT NULL DEFAULT '[]'::jsonb,
  exclusions text[] NOT NULL DEFAULT '{}',
  clarifications text[] NOT NULL DEFAULT '{}',
  extraction_hints text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (organization_id, key)
);

CREATE TABLE IF NOT EXISTS public.proposal_variations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  name text NOT NULL,
  sort integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','selected','archived')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Parsed quote files. proposal_documents (Google Docs/uploads) is a different, older table.
CREATE TABLE IF NOT EXISTS public.proposal_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  attachment_id uuid REFERENCES public.attachments(id) ON DELETE SET NULL,
  variation_id uuid REFERENCES public.proposal_variations(id) ON DELETE SET NULL,
  sha256 text NOT NULL,
  kind text NOT NULL DEFAULT 'other'
    CHECK (kind IN ('quote','drawing','spec','photo','request','other')),
  kind_confirmed boolean NOT NULL DEFAULT false,
  parser text NOT NULL DEFAULT 'none' CHECK (parser IN ('sif','sheet','ai','none')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','parsed','failed','needs_review')),
  manufacturer_profile_id uuid REFERENCES public.manufacturer_profiles(id) ON DELETE SET NULL,
  stated_totals jsonb,
  check_result jsonb,
  extraction jsonb,
  usage jsonb NOT NULL DEFAULT '[]'::jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.proposal_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  variation_id uuid REFERENCES public.proposal_variations(id) ON DELETE CASCADE,
  source_document_id uuid REFERENCES public.proposal_files(id) ON DELETE SET NULL,
  source_ref jsonb,
  manufacturer text,
  manufacturer_code text,
  part_number text,
  description text NOT NULL DEFAULT '',
  options text[] NOT NULL DEFAULT '{}',
  tag text,
  product_type text,
  spec_section text,
  quantity numeric(12,3) NOT NULL DEFAULT 1,
  unit text,
  list_unit_cents bigint,
  discount_pct numeric(6,3),
  net_unit_cents bigint,
  net_ext_cents bigint,
  category text NOT NULL DEFAULT 'product'
    CHECK (category IN ('product','freight','labor','fee','tax','other')),
  status text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','needs_review','needs_reprice')),
  confidence numeric(3,2),
  added_by_dealer boolean NOT NULL DEFAULT false,
  supersedes_line_id uuid REFERENCES public.proposal_lines(id) ON DELETE SET NULL,
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Priced snapshots. The proposal engine's rendered documents are proposal_renders.
CREATE TABLE IF NOT EXISTS public.proposal_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  number integer NOT NULL,
  parent_id uuid REFERENCES public.proposal_versions(id) ON DELETE SET NULL,
  snapshot jsonb NOT NULL,
  ops jsonb NOT NULL DEFAULT '[]'::jsonb,
  totals jsonb NOT NULL DEFAULT '{}'::jsonb,
  message_id uuid,
  reason text,
  diff jsonb,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (proposal_id, number)
);

CREATE TABLE IF NOT EXISTS public.proposal_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL REFERENCES public.proposals(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','assistant','tool')),
  content text NOT NULL DEFAULT '',
  proposed_ops jsonb,
  state text CHECK (state IN ('proposed','applied','rejected')),
  version_id uuid REFERENCES public.proposal_versions(id) ON DELETE SET NULL,
  model text,
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(10,5),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Circular references, added once both sides exist.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposals_current_version_id_fkey') THEN
    ALTER TABLE public.proposals ADD CONSTRAINT proposals_current_version_id_fkey
      FOREIGN KEY (current_version_id) REFERENCES public.proposal_versions(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposals_won_variation_id_fkey') THEN
    ALTER TABLE public.proposals ADD CONSTRAINT proposals_won_variation_id_fkey
      FOREIGN KEY (won_variation_id) REFERENCES public.proposal_variations(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_versions_message_id_fkey') THEN
    ALTER TABLE public.proposal_versions ADD CONSTRAINT proposal_versions_message_id_fkey
      FOREIGN KEY (message_id) REFERENCES public.proposal_messages(id) ON DELETE SET NULL;
  END IF;
END $$;

-- Indexes
CREATE INDEX IF NOT EXISTS idx_proposals_company ON public.proposals (company_id) WHERE company_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_proposals_contact ON public.proposals (contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_proposals_quote_flow ON public.proposals (organization_id, created_at DESC) WHERE flow = 'quote';
CREATE INDEX IF NOT EXISTS proposal_variations_proposal_idx ON public.proposal_variations (proposal_id);
CREATE INDEX IF NOT EXISTS proposal_variations_org_idx ON public.proposal_variations (organization_id);
CREATE INDEX IF NOT EXISTS proposal_files_proposal_idx ON public.proposal_files (proposal_id);
CREATE INDEX IF NOT EXISTS proposal_files_org_idx ON public.proposal_files (organization_id);
CREATE INDEX IF NOT EXISTS proposal_files_attachment_idx ON public.proposal_files (attachment_id);
CREATE INDEX IF NOT EXISTS proposal_files_variation_idx ON public.proposal_files (variation_id);
CREATE INDEX IF NOT EXISTS proposal_lines_proposal_idx ON public.proposal_lines (proposal_id);
CREATE INDEX IF NOT EXISTS proposal_lines_variation_idx ON public.proposal_lines (variation_id);
CREATE INDEX IF NOT EXISTS proposal_lines_org_idx ON public.proposal_lines (organization_id);
CREATE INDEX IF NOT EXISTS proposal_lines_source_doc_idx ON public.proposal_lines (source_document_id);
CREATE INDEX IF NOT EXISTS proposal_versions_org_idx ON public.proposal_versions (organization_id);
CREATE INDEX IF NOT EXISTS proposal_messages_proposal_idx ON public.proposal_messages (proposal_id, created_at);
CREATE INDEX IF NOT EXISTS proposal_messages_org_idx ON public.proposal_messages (organization_id);
CREATE INDEX IF NOT EXISTS manufacturer_profiles_org_idx ON public.manufacturer_profiles (organization_id);
CREATE INDEX IF NOT EXISTS product_type_packs_org_idx ON public.product_type_packs (organization_id);

-- updated_at triggers. proposals has none on production (the app sets it); left alone.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['proposal_lines','manufacturer_profiles','product_type_packs'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS set_%1$s_updated_at ON public.%1$s', t);
    EXECUTE format('CREATE TRIGGER set_%1$s_updated_at BEFORE UPDATE ON public.%1$s FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at()', t);
  END LOOP;
END $$;

-- RLS. proposals keeps its production policies.
ALTER TABLE public.proposal_variations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proposal_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manufacturer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_type_packs ENABLE ROW LEVEL SECURITY;

-- Members read/insert/update, Owner/Admin delete.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['proposal_variations','proposal_lines','manufacturer_profiles'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Members can view %1$s" ON public.%1$s', t);
    EXECUTE format('CREATE POLICY "Members can view %1$s" ON public.%1$s FOR SELECT TO authenticated USING (public.is_active_member((SELECT auth.uid()), organization_id))', t);
    EXECUTE format('DROP POLICY IF EXISTS "Members can insert %1$s" ON public.%1$s', t);
    EXECUTE format('CREATE POLICY "Members can insert %1$s" ON public.%1$s FOR INSERT TO authenticated WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id))', t);
    EXECUTE format('DROP POLICY IF EXISTS "Members can update %1$s" ON public.%1$s', t);
    EXECUTE format('CREATE POLICY "Members can update %1$s" ON public.%1$s FOR UPDATE TO authenticated USING (public.is_active_member((SELECT auth.uid()), organization_id)) WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id))', t);
    EXECUTE format('DROP POLICY IF EXISTS "Admins can delete %1$s" ON public.%1$s', t);
    EXECUTE format('CREATE POLICY "Admins can delete %1$s" ON public.%1$s FOR DELETE TO authenticated USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY[''Owner''::text,''Admin''::text]))', t);
  END LOOP;
END $$;

-- proposal_files: the edge function inserts with the service role; members write through RPCs only.
DROP POLICY IF EXISTS "Members can view proposal_files" ON public.proposal_files;
CREATE POLICY "Members can view proposal_files" ON public.proposal_files FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

-- Versions and messages: read-only for users; history is written by functions.
DROP POLICY IF EXISTS "Members can view proposal_versions" ON public.proposal_versions;
CREATE POLICY "Members can view proposal_versions" ON public.proposal_versions FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));
DROP POLICY IF EXISTS "Members can view proposal_messages" ON public.proposal_messages;
CREATE POLICY "Members can view proposal_messages" ON public.proposal_messages FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

-- product_type_packs: system rows (NULL org) readable by all; admins manage their own.
DROP POLICY IF EXISTS "Members can view product_type_packs" ON public.product_type_packs;
CREATE POLICY "Members can view product_type_packs" ON public.product_type_packs FOR SELECT TO authenticated
  USING (organization_id IS NULL OR public.is_active_member((SELECT auth.uid()), organization_id));
DROP POLICY IF EXISTS "Admins can insert product_type_packs" ON public.product_type_packs;
CREATE POLICY "Admins can insert product_type_packs" ON public.product_type_packs FOR INSERT TO authenticated
  WITH CHECK (organization_id IS NOT NULL AND public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text,'Admin'::text]));
DROP POLICY IF EXISTS "Admins can update product_type_packs" ON public.product_type_packs;
CREATE POLICY "Admins can update product_type_packs" ON public.product_type_packs FOR UPDATE TO authenticated
  USING (organization_id IS NOT NULL AND public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text,'Admin'::text]))
  WITH CHECK (organization_id IS NOT NULL AND public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text,'Admin'::text]));
DROP POLICY IF EXISTS "Admins can delete product_type_packs" ON public.product_type_packs;
CREATE POLICY "Admins can delete product_type_packs" ON public.product_type_packs FOR DELETE TO authenticated
  USING (organization_id IS NOT NULL AND public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text,'Admin'::text]));

-- Seeds: system packs
INSERT INTO public.product_type_packs (organization_id, key, name, csi_sections, labor_methods) VALUES
  (NULL, 'operable_wall', 'Operable walls', ARRAY['10 22 26','10 22 39'],
    '[{"method":"per_day","label":"Crew days"},{"method":"per_panel","label":"Per panel"}]'),
  (NULL, 'demountable_wall', 'Demountable walls', ARRAY['10 22 19'],
    '[{"method":"per_day","label":"Crew days"},{"method":"per_lf","label":"Per linear foot"}]'),
  (NULL, 'glass_front', 'Glass fronts', ARRAY['08 41 13'],
    '[{"method":"per_day","label":"Crew days"},{"method":"per_lf","label":"Per linear foot"}]'),
  (NULL, 'furniture', 'Furniture', ARRAY['12 50 00'],
    '[{"method":"per_day","label":"Crew days"},{"method":"per_hour","label":"Per hour"}]')
ON CONFLICT DO NOTHING;

-- ============================================================================
-- change_orders
-- ============================================================================
-- An event on a won proposal, not a proposal status (design §20): it starts a new
-- version from the signed one (from_version_id -> to_version_id) and has its
-- own small lifecycle. Deltas are computed from the two versions, in cents.
-- proposal / version foreign keys are added below. project_id
-- and the numeric sell_delta/cost_delta remain for project-only change orders.
CREATE TABLE IF NOT EXISTS public.change_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid,
  proposal_id uuid,
  from_version_id uuid,
  to_version_id uuid,

  change_order_number text,
  title text NOT NULL CHECK (btrim(title) <> ''),
  description text,

  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'sent', 'signed', 'declined')),

  -- Null until priced, which is not the same as zero.
  cost_delta_cents bigint,
  sell_delta_cents bigint,
  sell_delta numeric,
  cost_delta numeric,

  requested_by_name text,
  requested_at date NOT NULL DEFAULT CURRENT_DATE,
  responded_at date,

  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT change_orders_has_subject
    CHECK (project_id IS NOT NULL OR proposal_id IS NOT NULL),
  CONSTRAINT change_orders_answered_has_date
    CHECK (status NOT IN ('signed', 'declined') OR responded_at IS NOT NULL),
  -- Versions only make sense on a proposal; the FKs below tie them to it.
  CONSTRAINT change_orders_versions_need_proposal
    CHECK ((from_version_id IS NULL AND to_version_id IS NULL) OR proposal_id IS NOT NULL),
  FOREIGN KEY (project_id, organization_id) REFERENCES public.projects(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_change_orders_project
  ON public.change_orders (project_id, requested_at DESC) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_change_orders_proposal
  ON public.change_orders (proposal_id) WHERE proposal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_change_orders_open
  ON public.change_orders (organization_id) WHERE status IN ('open', 'sent');
CREATE UNIQUE INDEX IF NOT EXISTS idx_change_orders_number_unique
  ON public.change_orders (organization_id, change_order_number)
  WHERE change_order_number IS NOT NULL;

ALTER TABLE public.change_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view change orders" ON public.change_orders;
CREATE POLICY "Members can view change orders"
  ON public.change_orders FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can insert change orders" ON public.change_orders;
CREATE POLICY "Members can insert change orders"
  ON public.change_orders FOR INSERT TO authenticated
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can update change orders" ON public.change_orders;
CREATE POLICY "Members can update change orders"
  ON public.change_orders FOR UPDATE TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id))
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Admin can delete change orders" ON public.change_orders;
CREATE POLICY "Admin can delete change orders"
  ON public.change_orders FOR DELETE TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id,
                             ARRAY['Owner'::text, 'Admin'::text]));

DROP TRIGGER IF EXISTS set_change_orders_updated_at ON public.change_orders;
CREATE TRIGGER set_change_orders_updated_at
  BEFORE UPDATE ON public.change_orders
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Change-order versions belong to their own proposal.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_versions_id_proposal_key') THEN
    ALTER TABLE public.proposal_versions ADD CONSTRAINT proposal_versions_id_proposal_key UNIQUE (id, proposal_id);
  END IF;
  -- Back-office lines point here by (id, organization_id).
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_lines_id_org_key') THEN
    ALTER TABLE public.proposal_lines ADD CONSTRAINT proposal_lines_id_org_key UNIQUE (id, organization_id);
  END IF;
END $$;
ALTER TABLE public.change_orders DROP CONSTRAINT IF EXISTS change_orders_from_version_fkey;
ALTER TABLE public.change_orders ADD CONSTRAINT change_orders_from_version_fkey
  FOREIGN KEY (from_version_id, proposal_id) REFERENCES public.proposal_versions(id, proposal_id) ON DELETE SET NULL (from_version_id);
ALTER TABLE public.change_orders DROP CONSTRAINT IF EXISTS change_orders_to_version_fkey;
ALTER TABLE public.change_orders ADD CONSTRAINT change_orders_to_version_fkey
  FOREIGN KEY (to_version_id, proposal_id) REFERENCES public.proposal_versions(id, proposal_id) ON DELETE SET NULL (to_version_id);

-- One usage log for all AI calls; proposal_id is already on it.
ALTER TABLE public.proposal_ai_usage ADD COLUMN IF NOT EXISTS call text;
