-- Bid quoting: bids, parsed quote files, variations, lines, versions, chat, manufacturer profiles, product-type packs.
-- See docs/superpowers/specs/2026-12-02-bid-quoting-design.md section 9. Money is bigint cents.

CREATE TABLE IF NOT EXISTS public.bids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  bid_number text NOT NULL,
  name text NOT NULL DEFAULT '',
  contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  site_address text,
  due_date date,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','sent','won','lost','archived')),
  current_version_id uuid,
  won_variation_id uuid,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, bid_number)
);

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

CREATE TABLE IF NOT EXISTS public.bid_variations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  bid_id uuid NOT NULL REFERENCES public.bids(id) ON DELETE CASCADE,
  name text NOT NULL,
  sort integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','selected','archived')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bid_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  bid_id uuid NOT NULL REFERENCES public.bids(id) ON DELETE CASCADE,
  attachment_id uuid REFERENCES public.attachments(id) ON DELETE SET NULL,
  variation_id uuid REFERENCES public.bid_variations(id) ON DELETE SET NULL,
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
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bid_id, sha256)
);

CREATE TABLE IF NOT EXISTS public.bid_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  bid_id uuid NOT NULL REFERENCES public.bids(id) ON DELETE CASCADE,
  variation_id uuid REFERENCES public.bid_variations(id) ON DELETE CASCADE,
  source_document_id uuid REFERENCES public.bid_documents(id) ON DELETE SET NULL,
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
  supersedes_line_id uuid REFERENCES public.bid_lines(id) ON DELETE SET NULL,
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bid_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  bid_id uuid NOT NULL REFERENCES public.bids(id) ON DELETE CASCADE,
  number integer NOT NULL,
  parent_id uuid REFERENCES public.bid_versions(id) ON DELETE SET NULL,
  snapshot jsonb NOT NULL,
  ops jsonb NOT NULL DEFAULT '[]'::jsonb,
  totals jsonb NOT NULL DEFAULT '{}'::jsonb,
  message_id uuid,
  reason text,
  diff jsonb,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bid_id, number)
);

CREATE TABLE IF NOT EXISTS public.bid_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  bid_id uuid NOT NULL REFERENCES public.bids(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','assistant','tool')),
  content text NOT NULL DEFAULT '',
  proposed_ops jsonb,
  state text CHECK (state IN ('proposed','applied','rejected')),
  version_id uuid REFERENCES public.bid_versions(id) ON DELETE SET NULL,
  model text,
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(10,5),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Circular references, added once both sides exist.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bids_current_version_id_fkey') THEN
    ALTER TABLE public.bids ADD CONSTRAINT bids_current_version_id_fkey
      FOREIGN KEY (current_version_id) REFERENCES public.bid_versions(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bids_won_variation_id_fkey') THEN
    ALTER TABLE public.bids ADD CONSTRAINT bids_won_variation_id_fkey
      FOREIGN KEY (won_variation_id) REFERENCES public.bid_variations(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bid_versions_message_id_fkey') THEN
    ALTER TABLE public.bid_versions ADD CONSTRAINT bid_versions_message_id_fkey
      FOREIGN KEY (message_id) REFERENCES public.bid_messages(id) ON DELETE SET NULL;
  END IF;
END $$;

-- Indexes
CREATE INDEX IF NOT EXISTS bids_org_idx ON public.bids (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS bids_company_idx ON public.bids (company_id);
CREATE INDEX IF NOT EXISTS bids_contact_idx ON public.bids (contact_id);
CREATE INDEX IF NOT EXISTS bids_project_idx ON public.bids (project_id);
CREATE INDEX IF NOT EXISTS bid_variations_bid_idx ON public.bid_variations (bid_id);
CREATE INDEX IF NOT EXISTS bid_variations_org_idx ON public.bid_variations (organization_id);
CREATE INDEX IF NOT EXISTS bid_documents_bid_idx ON public.bid_documents (bid_id);
CREATE INDEX IF NOT EXISTS bid_documents_org_idx ON public.bid_documents (organization_id);
CREATE INDEX IF NOT EXISTS bid_documents_attachment_idx ON public.bid_documents (attachment_id);
CREATE INDEX IF NOT EXISTS bid_documents_variation_idx ON public.bid_documents (variation_id);
CREATE INDEX IF NOT EXISTS bid_lines_bid_idx ON public.bid_lines (bid_id);
CREATE INDEX IF NOT EXISTS bid_lines_variation_idx ON public.bid_lines (variation_id);
CREATE INDEX IF NOT EXISTS bid_lines_org_idx ON public.bid_lines (organization_id);
CREATE INDEX IF NOT EXISTS bid_lines_source_doc_idx ON public.bid_lines (source_document_id);
CREATE INDEX IF NOT EXISTS bid_versions_org_idx ON public.bid_versions (organization_id);
CREATE INDEX IF NOT EXISTS bid_messages_bid_idx ON public.bid_messages (bid_id, created_at);
CREATE INDEX IF NOT EXISTS bid_messages_org_idx ON public.bid_messages (organization_id);
CREATE INDEX IF NOT EXISTS manufacturer_profiles_org_idx ON public.manufacturer_profiles (organization_id);
CREATE INDEX IF NOT EXISTS product_type_packs_org_idx ON public.product_type_packs (organization_id);

-- updated_at triggers
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['bids','bid_lines','manufacturer_profiles','product_type_packs'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS set_%1$s_updated_at ON public.%1$s', t);
    EXECUTE format('CREATE TRIGGER set_%1$s_updated_at BEFORE UPDATE ON public.%1$s FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at()', t);
  END LOOP;
END $$;

-- RLS
ALTER TABLE public.bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bid_variations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bid_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bid_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bid_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bid_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manufacturer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_type_packs ENABLE ROW LEVEL SECURITY;

-- Members read/insert/update, Owner/Admin delete.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['bids','bid_variations','bid_lines','manufacturer_profiles'] LOOP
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

-- bid_documents: the edge function inserts with the service role; no INSERT policy.
DROP POLICY IF EXISTS "Members can view bid_documents" ON public.bid_documents;
CREATE POLICY "Members can view bid_documents" ON public.bid_documents FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));
DROP POLICY IF EXISTS "Members can update bid_documents" ON public.bid_documents;
CREATE POLICY "Members can update bid_documents" ON public.bid_documents FOR UPDATE TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id))
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

-- Versions and messages: read-only for users; history is written by functions.
DROP POLICY IF EXISTS "Members can view bid_versions" ON public.bid_versions;
CREATE POLICY "Members can view bid_versions" ON public.bid_versions FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));
DROP POLICY IF EXISTS "Members can view bid_messages" ON public.bid_messages;
CREATE POLICY "Members can view bid_messages" ON public.bid_messages FOR SELECT TO authenticated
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

-- attachments: allow bid files
ALTER TABLE public.attachments DROP CONSTRAINT IF EXISTS attachments_entity_type_check;
ALTER TABLE public.attachments ADD CONSTRAINT attachments_entity_type_check
  CHECK (entity_type IN ('project','proposal','company','receipt','work_order','punch_item','bid'));
ALTER TABLE public.attachments DROP CONSTRAINT IF EXISTS attachments_document_type_check;
ALTER TABLE public.attachments ADD CONSTRAINT attachments_document_type_check
  CHECK (document_type IN ('packing_slip','bill_of_lading','damage_photo',
    'vendor_invoice','customer_invoice','quote','proposal','drawing','specification','spec_file',
    'photo','contract','other','sif','spreadsheet','request'));

-- Back-office links to proposals (those tables run first, so the FKs land here).
-- Composite keys keep a line on its own organization's bid line, and a change
-- order's versions on its own bid.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bid_lines_id_org_key') THEN
    ALTER TABLE public.bid_lines ADD CONSTRAINT bid_lines_id_org_key UNIQUE (id, organization_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bid_versions_id_bid_key') THEN
    ALTER TABLE public.bid_versions ADD CONSTRAINT bid_versions_id_bid_key UNIQUE (id, bid_id);
  END IF;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['shipment_lines','receipt_lines','work_order_lines'] LOOP
    EXECUTE format('ALTER TABLE public.%1$s DROP CONSTRAINT IF EXISTS %1$s_bid_line_fkey', t);
    EXECUTE format('ALTER TABLE public.%1$s ADD CONSTRAINT %1$s_bid_line_fkey FOREIGN KEY (bid_line_id, organization_id) REFERENCES public.bid_lines(id, organization_id) ON DELETE SET NULL (bid_line_id)', t);
  END LOOP;
END $$;
ALTER TABLE public.change_orders DROP CONSTRAINT IF EXISTS change_orders_from_version_fkey;
ALTER TABLE public.change_orders ADD CONSTRAINT change_orders_from_version_fkey
  FOREIGN KEY (from_version_id, bid_id) REFERENCES public.bid_versions(id, bid_id) ON DELETE SET NULL (from_version_id);
ALTER TABLE public.change_orders DROP CONSTRAINT IF EXISTS change_orders_to_version_fkey;
ALTER TABLE public.change_orders ADD CONSTRAINT change_orders_to_version_fkey
  FOREIGN KEY (to_version_id, bid_id) REFERENCES public.bid_versions(id, bid_id) ON DELETE SET NULL (to_version_id);

-- One usage log for all AI calls
ALTER TABLE public.proposal_ai_usage
  ADD COLUMN IF NOT EXISTS bid_id uuid REFERENCES public.bids(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS call text;
CREATE INDEX IF NOT EXISTS proposal_ai_usage_bid_idx ON public.proposal_ai_usage (bid_id);
