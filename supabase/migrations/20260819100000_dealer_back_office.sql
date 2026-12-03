-- Dealer back office for Division 10 quoting (design §19, §20).
--
-- Rewritten in place 2026-12-03: nothing here had reached production, so the
-- ordering half (sales orders, manufacturer POs, acknowledgments, variance)
-- was removed outright rather than dropped by a later migration.
--
--   companies, attachments, crews, document numbering, project notes
--   delivery   shipments (+ carrier tracking) and receipts, on the project
--   install    work orders and the schedule, on the project
--   change_orders, project_activity, project_progress
--
-- Delivery and install lines are free text with an optional bid_line_id; the
-- bid_line / bid / bid_version foreign keys are added by the bids migration,
-- which runs later. Quantities are summed from these lines, never stored.

-- ============================================================================
-- Same-organization keys
-- ============================================================================
-- Back-office rows reference their parents by (id, organization_id), so a row
-- can never point at another organization's job. Same pattern as the bids.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_id_org_key') THEN
    ALTER TABLE public.projects ADD CONSTRAINT projects_id_org_key UNIQUE (id, organization_id);
  END IF;
END $$;

-- ============================================================================
-- companies  (the customer account you sell to)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  -- Legal entity name when it differs from the trading name (used on invoices).
  legal_name text,
  company_type text NOT NULL DEFAULT 'Customer'
    CHECK (company_type IN ('Customer', 'Prospect', 'Partner', 'Other')),

  -- Bill-to
  billing_address_line1 text,
  billing_address_line2 text,
  billing_city text,
  billing_state text,
  billing_postal_code text,
  billing_country text DEFAULT 'US',

  -- Default ship-to. A job site may differ; this is the fallback.
  shipping_address_line1 text,
  shipping_address_line2 text,
  shipping_city text,
  shipping_state text,
  shipping_postal_code text,
  shipping_country text DEFAULT 'US',

  phone text,
  website text,

  -- Commercial terms
  payment_terms text DEFAULT 'Net 30',
  tax_exempt boolean NOT NULL DEFAULT false,
  tax_exempt_certificate text,
  -- Overrides the state-derived rate when set (some jurisdictions/contracts differ).
  default_tax_rate numeric CHECK (default_tax_rate IS NULL OR default_tax_rate >= 0),

  primary_contact_id uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  -- Customer id in the accounting system, so invoices post to the right account.
  external_accounting_id text,

  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_companies_org
  ON public.companies (organization_id);
-- Supports the company picker: active companies for an org, alphabetical.
CREATE INDEX IF NOT EXISTS idx_companies_org_active_name
  ON public.companies (organization_id, is_active, name);
CREATE UNIQUE INDEX IF NOT EXISTS idx_companies_org_name_unique
  ON public.companies (organization_id, lower(name));

ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view companies" ON public.companies;
CREATE POLICY "Members can view companies"
  ON public.companies FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can insert companies" ON public.companies;
CREATE POLICY "Members can insert companies"
  ON public.companies FOR INSERT TO authenticated
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can update companies" ON public.companies;
CREATE POLICY "Members can update companies"
  ON public.companies FOR UPDATE TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id))
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

-- Deleting a customer account cascades into its history, so it stays with
-- Owner/Admin. Everyone else deactivates instead.
DROP POLICY IF EXISTS "Admin can delete companies" ON public.companies;
CREATE POLICY "Admin can delete companies"
  ON public.companies FOR DELETE TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]));

DROP TRIGGER IF EXISTS set_companies_updated_at ON public.companies;
CREATE TRIGGER set_companies_updated_at
  BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- contacts.company_id  (a person belongs to a company)
-- ============================================================================
ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_company
  ON public.contacts (company_id) WHERE company_id IS NOT NULL;

COMMENT ON COLUMN public.contacts.company_id IS
  'Optional employer. Contacts remain people; companies are the account. Supersedes the free-text contacts.company_name, which is retained as the pre-migration value and as the fallback label for contacts not yet linked to a company.';

-- ============================================================================
-- attachments  (polymorphic: a file hangs off the thing it documents)
-- ============================================================================
-- Files live in the private projects-attachments bucket, served by signed URL.
CREATE TABLE IF NOT EXISTS public.attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,

  -- What this file hangs off. No FK: the target table varies by row.
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  -- What the file is, independent of what it is attached to.
  document_type text NOT NULL DEFAULT 'other',

  file_name text NOT NULL,
  file_path text NOT NULL,
  file_size bigint NOT NULL,
  file_type text NOT NULL,
  description text,

  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Stated apart from the table: databases built from supabase/scripts already
-- have attachments with the ordering-era values, which are cleared first. The
-- lists include the bid values so re-running after the bids migration is safe.
DELETE FROM public.attachments
 WHERE entity_type IN ('vendor', 'sales_order', 'order_line', 'vendor_po', 'acknowledgment');
UPDATE public.attachments SET document_type = 'other' WHERE document_type = 'acknowledgment';
ALTER TABLE public.attachments DROP CONSTRAINT IF EXISTS attachments_entity_type_check;
ALTER TABLE public.attachments ADD CONSTRAINT attachments_entity_type_check
  CHECK (entity_type IN ('project', 'proposal', 'company', 'receipt', 'work_order', 'punch_item', 'bid'));
ALTER TABLE public.attachments DROP CONSTRAINT IF EXISTS attachments_document_type_check;
ALTER TABLE public.attachments ADD CONSTRAINT attachments_document_type_check
  CHECK (document_type IN ('packing_slip', 'bill_of_lading', 'damage_photo', 'vendor_invoice',
    'customer_invoice', 'quote', 'proposal', 'drawing', 'specification', 'spec_file',
    'photo', 'contract', 'other', 'sif', 'spreadsheet', 'request'));

-- The dominant read: everything attached to one thing, newest first.
CREATE INDEX IF NOT EXISTS idx_attachments_entity
  ON public.attachments (entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_attachments_org
  ON public.attachments (organization_id);
CREATE INDEX IF NOT EXISTS idx_attachments_org_doctype
  ON public.attachments (organization_id, document_type, created_at DESC);

ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;

-- Warehouse and field staff have to be able to attach a damage photo or a
-- signed delivery ticket, so read and write are open to active members. The
-- documents themselves carry no margin data; discounts and cost live elsewhere.
DROP POLICY IF EXISTS "Members can view attachments" ON public.attachments;
CREATE POLICY "Members can view attachments"
  ON public.attachments FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can insert attachments" ON public.attachments;
CREATE POLICY "Members can insert attachments"
  ON public.attachments FOR INSERT TO authenticated
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

-- Editing the description of someone else's upload is an admin action; your own
-- upload is yours to correct.
DROP POLICY IF EXISTS "Uploader or admin can update attachments" ON public.attachments;
CREATE POLICY "Uploader or admin can update attachments"
  ON public.attachments FOR UPDATE TO authenticated
  USING (
    uploaded_by = (SELECT auth.uid())
    OR public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text])
  )
  WITH CHECK (
    uploaded_by = (SELECT auth.uid())
    OR public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text])
  );

-- Deleting evidence in a freight claim is consequential. Same rule as update.
DROP POLICY IF EXISTS "Uploader or admin can delete attachments" ON public.attachments;
CREATE POLICY "Uploader or admin can delete attachments"
  ON public.attachments FOR DELETE TO authenticated
  USING (
    uploaded_by = (SELECT auth.uid())
    OR public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text])
  );

DROP TRIGGER IF EXISTS set_attachments_updated_at ON public.attachments;
CREATE TRIGGER set_attachments_updated_at
  BEFORE UPDATE ON public.attachments
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- Fold project_attachments in, then drop it (one transaction: a failed copy loses nothing)
-- ============================================================================
-- created_at/updated_at are carried across so file history is preserved rather
-- than every legacy file appearing to have been uploaded at migration time.

-- Absent on databases built from supabase/scripts.
DO $$
BEGIN
  IF to_regclass('public.project_attachments') IS NULL THEN
    RETURN;
  END IF;
    INSERT INTO public.attachments (
      id,
      organization_id,
      entity_type,
      entity_id,
      document_type,
      file_name,
      file_path,
      file_size,
      file_type,
      description,
      uploaded_by,
      created_at,
      updated_at
    )
    SELECT
      pa.id,
      pa.organization_id,
      'project',
      pa.project_id,
      CASE pa.category
        WHEN 'drawing'       THEN 'drawing'
        WHEN 'invoice'       THEN 'customer_invoice'
        WHEN 'photo'         THEN 'photo'
        WHEN 'contract'      THEN 'contract'
        WHEN 'proposal'      THEN 'proposal'
        WHEN 'specification' THEN 'specification'
        ELSE 'other'
      END,
      pa.file_name,
      pa.file_path,
      pa.file_size,
      pa.file_type,
      pa.description,
      -- project_attachments.uploaded_by is NOT NULL, but the user may since have
      -- been deleted; attachments.uploaded_by is ON DELETE SET NULL, so guard it.
      CASE WHEN EXISTS (SELECT 1 FROM auth.users u WHERE u.id = pa.uploaded_by)
           THEN pa.uploaded_by
           ELSE NULL
      END,
      pa.created_at,
      pa.updated_at
    FROM public.project_attachments pa
    -- Idempotent: re-running the migration must not duplicate rows.
    WHERE NOT EXISTS (
      SELECT 1 FROM public.attachments a WHERE a.id = pa.id
    );
END
$$;

DROP TABLE IF EXISTS public.project_attachments;

-- The trigger function existed only to stamp updated_at on that table;
-- attachments uses the shared handle_updated_at().
DROP FUNCTION IF EXISTS public.update_project_attachments_updated_at();

COMMENT ON TABLE public.attachments IS
  'Polymorphic file attachments. Supersedes project_attachments, which was folded in on 2026-08-19. entity_id has no foreign key; parent deletes must clean up here explicitly.';

-- ============================================================================
-- Drop the product catalog hierarchy (the dealer keeps a flat products list)
-- ============================================================================
DROP VIEW IF EXISTS public.v_models_by_manufacturer;
DROP VIEW IF EXISTS public.v_manufacturers_by_domain;

DROP TABLE IF EXISTS public.config_option_group_metadata CASCADE;
DROP TABLE IF EXISTS public.config_value_sets CASCADE;
DROP TABLE IF EXISTS public.product_models CASCADE;
DROP TABLE IF EXISTS public.product_series CASCADE;
DROP TABLE IF EXISTS public.product_line CASCADE;
DROP TABLE IF EXISTS public.manufacturer_product_domains CASCADE;
DROP TABLE IF EXISTS public.product_manufacturers CASCADE;
DROP TABLE IF EXISTS public.product_category CASCADE;
DROP TABLE IF EXISTS public.product_domain CASCADE;

-- ============================================================================
-- Functions
-- ============================================================================
-- DROP TABLE ... CASCADE removes the triggers attached to these tables but not
-- the functions themselves, so anything specific to the catalog is dropped by
-- hand. Note that the updated_at triggers all called the SHARED
-- handle_updated_at(), which many surviving tables still use -- it stays.

-- Validated the configuration schema JSONB on product_models. The CHECK
-- constraint that called it went with the table.
DROP FUNCTION IF EXISTS public.is_valid_config_schema(jsonb);

-- Resolved a model's merged configuration (schema + option values + rules) for
-- the cascading product selector, which has been replaced by a flat picker over
-- `products`.
DROP FUNCTION IF EXISTS public.get_model_configuration(uuid);

-- Read option value sets for the configuration UI. Both were only ever called
-- through that UI, which is gone.
DROP FUNCTION IF EXISTS public.get_value_set(character varying);
DROP FUNCTION IF EXISTS public.get_value_sets_by_slugs(character varying[]);

COMMENT ON TABLE public.products IS
  'The dealer''s own product list — labor, freight, install, and ancillary items. Manufacturer, series, and model are plain text; there is deliberately no catalog hierarchy behind them, because specification tools resolve furniture part numbers and list price upstream.';

-- Some local databases built a vendor address book from an earlier draft of
-- this file. No-op everywhere else.
DROP TABLE IF EXISTS public.vendor_discounts;
DROP TABLE IF EXISTS public.vendors;

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ============================================================================
-- crews
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.crews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,

  crew_type text NOT NULL DEFAULT 'Install'
    CHECK (crew_type IN ('Install', 'Delivery', 'Service', 'Mixed')),

  -- How many people. Drives how much work a day can absorb.
  size integer NOT NULL DEFAULT 2 CHECK (size > 0),

  -- Burdened cost per crew-hour. This is the cost side of every self-performed
  -- line -- product cost comes from a manufacturer invoice, labor cost comes
  -- from here, and job costing needs both.
  hourly_cost numeric CHECK (hourly_cost IS NULL OR hourly_cost >= 0),

  -- Contact for the lead, so a PM can reach the site.
  lead_name text,
  lead_phone text,

  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT crews_id_org_key UNIQUE (id, organization_id)
);

CREATE INDEX IF NOT EXISTS idx_crews_org_active
  ON public.crews (organization_id, is_active, name);
CREATE UNIQUE INDEX IF NOT EXISTS idx_crews_org_name_unique
  ON public.crews (organization_id, lower(name));

ALTER TABLE public.crews ENABLE ROW LEVEL SECURITY;

-- Everyone can see who the crews are; only admins change the roster, because
-- hourly_cost is cost data.
DROP POLICY IF EXISTS "Members can view crews" ON public.crews;
CREATE POLICY "Members can view crews"
  ON public.crews FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Admin can insert crews" ON public.crews;
CREATE POLICY "Admin can insert crews"
  ON public.crews FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]));

DROP POLICY IF EXISTS "Admin can update crews" ON public.crews;
CREATE POLICY "Admin can update crews"
  ON public.crews FOR UPDATE TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]))
  WITH CHECK (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]));

DROP POLICY IF EXISTS "Admin can delete crews" ON public.crews;
CREATE POLICY "Admin can delete crews"
  ON public.crews FOR DELETE TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]));

DROP TRIGGER IF EXISTS set_crews_updated_at ON public.crews;
CREATE TRIGGER set_crews_updated_at
  BEFORE UPDATE ON public.crews
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- allocate_document_number
-- ============================================================================
-- Counter rather than read-max-plus-one, which races. Returns the number;
-- formatting stays in numberingConfigService. SECURITY DEFINER because the
-- counter lives on organizations (Owner/Admin-only under RLS); the membership
-- check inside is the security boundary.

CREATE OR REPLACE FUNCTION public.allocate_document_number(
  p_organization_id uuid,
  p_document_type text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_next integer;
BEGIN
  IF p_organization_id IS NULL OR NULLIF(btrim(p_document_type), '') IS NULL THEN
    RAISE EXCEPTION 'organization and document type are both required';
  END IF;

  -- The security boundary. SECURITY DEFINER bypasses RLS, so membership is
  -- checked here rather than inherited.
  IF NOT public.is_active_member(auth.uid(), p_organization_id) THEN
    RAISE EXCEPTION 'Not a member of this organization';
  END IF;

  -- Merge rather than jsonb_set: jsonb_set will not create the intermediate
  -- object for a document type that has never been configured, and merging
  -- preserves any prefix and separators an admin has already set.
  UPDATE public.organizations o
     SET numbering_config =
           COALESCE(o.numbering_config, '{}'::jsonb)
           || jsonb_build_object(
                p_document_type,
                COALESCE(o.numbering_config -> p_document_type, '{}'::jsonb)
                || jsonb_build_object(
                     'lastNumber',
                     COALESCE(
                       (o.numbering_config -> p_document_type ->> 'lastNumber')::integer,
                       1000
                     ) + 1
                   )
              )
   WHERE o.id = p_organization_id
  RETURNING (numbering_config -> p_document_type ->> 'lastNumber')::integer
  INTO v_next;

  IF v_next IS NULL THEN
    RAISE EXCEPTION 'Organization not found';
  END IF;

  RETURN v_next;
END;
$$;

COMMENT ON FUNCTION public.allocate_document_number(uuid, text) IS
  'Atomically allocate the next document number for an organization and document type. Returns the number; formatting belongs to the application. SECURITY DEFINER because bumping the counter writes to organizations, which RLS restricts to Owner/Admin -- membership is checked inside.';

REVOKE ALL ON FUNCTION public.allocate_document_number(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.allocate_document_number(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_document_number(uuid, text) TO service_role;

-- ============================================================================
-- project_notes  (what the next person on the job needs to know)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.project_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,

  body text NOT NULL CHECK (btrim(body) <> ''),
  -- Pinned notes lead the feed regardless of age. Site access and access codes
  -- stay relevant for months; a status update does not.
  is_pinned boolean NOT NULL DEFAULT false,

  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  FOREIGN KEY (project_id, organization_id) REFERENCES public.projects(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_project_notes_project
  ON public.project_notes (project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_notes_pinned
  ON public.project_notes (project_id) WHERE is_pinned;

ALTER TABLE public.project_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view project notes" ON public.project_notes;
CREATE POLICY "Members can view project notes"
  ON public.project_notes FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can insert project notes" ON public.project_notes;
CREATE POLICY "Members can insert project notes"
  ON public.project_notes FOR INSERT TO authenticated
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

-- Editing someone else's note rewrites the record of what they said. Pinning is
-- the exception a team needs, so admins may update any note.
DROP POLICY IF EXISTS "Authors and admins can update project notes" ON public.project_notes;
CREATE POLICY "Authors and admins can update project notes"
  ON public.project_notes FOR UPDATE TO authenticated
  USING (
    public.is_active_member((SELECT auth.uid()), organization_id)
    AND (created_by = (SELECT auth.uid())
         OR public.has_org_role((SELECT auth.uid()), organization_id,
                                ARRAY['Owner'::text, 'Admin'::text]))
  )
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Authors and admins can delete project notes" ON public.project_notes;
CREATE POLICY "Authors and admins can delete project notes"
  ON public.project_notes FOR DELETE TO authenticated
  USING (
    created_by = (SELECT auth.uid())
    OR public.has_org_role((SELECT auth.uid()), organization_id,
                           ARRAY['Owner'::text, 'Admin'::text])
  );

DROP TRIGGER IF EXISTS set_project_notes_updated_at ON public.project_notes;
CREATE TRIGGER set_project_notes_updated_at
  BEFORE UPDATE ON public.project_notes
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- shipments  (freight between the factory and the site)
-- ============================================================================
-- Carrier state (status, ETA, scans) is OBSERVED: written only by
-- apply_tracking_update or, for own-truck freight, mark_manual_delivery. A
-- carrier "delivered" is not a receipt; counting happens in receipts.
CREATE TABLE IF NOT EXISTS public.shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,

  -- ------------------------------------------------------------------
  -- Freight identity
  -- ------------------------------------------------------------------
  -- Normalized slug ('fedex', 'ups', 'usps', 'dhl', 'estes', 'odfl',
  -- 'own-truck', ...). What the provider is asked about. Kept separate from
  -- the display name because "Old Dominion", "ODFL", and "O.D." all mean one
  -- API slug.
  carrier_code text,
  -- What the paperwork called them. Shown to humans, never sent to an API.
  carrier_name text,

  -- Parcel identity.
  tracking_number text,
  -- LTL identity. The number the freight line's system actually answers to.
  pro_number text,
  bill_of_lading text,
  service_level text,

  -- ------------------------------------------------------------------
  -- Observed from the carrier. Written by the tracking provider only.
  -- ------------------------------------------------------------------
  tracking_status text NOT NULL DEFAULT 'pending'
    CHECK (tracking_status IN (
      'pending',            -- registered, carrier has not acknowledged it yet
      'info_received',      -- label/BOL created, freight not yet picked up
      'in_transit',
      'out_for_delivery',
      'available_for_pickup',
      'attempt_failed',
      'delivered',          -- the truck stopped. NOT the same as received.
      'exception',          -- damaged, refused, held, lost
      'expired',            -- carrier stopped reporting; number went cold
      'unknown'
    )),
  -- The carrier's own words for the current status. Kept verbatim: "Delayed
  -- due to weather in Memphis" is what the customer actually needs to hear,
  -- and no normalized enum will ever carry it.
  tracking_status_detail text,
  tracking_location text,

  ship_date date,
  -- The carrier's estimate, which moves.
  estimated_delivery_date date,
  delivered_at timestamptz,

  piece_count integer CHECK (piece_count IS NULL OR piece_count > 0),
  weight_lbs numeric CHECK (weight_lbs IS NULL OR weight_lbs > 0),

  -- ------------------------------------------------------------------
  -- Provider bookkeeping
  -- ------------------------------------------------------------------
  tracking_provider text NOT NULL DEFAULT 'manual'
    CHECK (tracking_provider IN ('aftership', 'easypost', 'manual')),
  -- The provider's handle for this shipment, so a refresh is one lookup rather
  -- than a search.
  provider_tracking_id text,
  -- When the provider last answered. A status with an old timestamp is a stale
  -- status, and the UI must be able to say so instead of presenting three-week
  -- -old news as current.
  last_checked_at timestamptz,
  -- Why the last attempt failed: bad number, unsupported carrier, quota
  -- exhausted. Surfaced, because a silently unpolled shipment reads as "no
  -- news" when it is really "we never asked".
  tracking_error text,
  -- Stops the poller. Set when the shipment is fully received, or when a number
  -- has gone cold and there is nothing left to learn.
  tracking_active boolean NOT NULL DEFAULT true,

  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- A shipment nobody can identify cannot be tracked or claimed against. The
  -- own-truck case is exempt: there is no number to give, and forcing someone
  -- to invent one is how "N/A" ends up in a tracking field.
  CONSTRAINT shipments_identifiable CHECK (
    tracking_provider = 'manual'
    OR COALESCE(NULLIF(btrim(tracking_number), ''), NULLIF(btrim(pro_number), '')) IS NOT NULL
  ),

  -- Same-organization guards: the job must be ours, and children key off these.
  FOREIGN KEY (project_id, organization_id) REFERENCES public.projects(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT shipments_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT shipments_id_project_key UNIQUE (id, project_id)
);

CREATE INDEX IF NOT EXISTS idx_shipments_project
  ON public.shipments (project_id, ship_date DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_shipments_org_status
  ON public.shipments (organization_id, tracking_status);
-- The poller's index: what is still worth asking about, oldest check first.
CREATE INDEX IF NOT EXISTS idx_shipments_poll_queue
  ON public.shipments (last_checked_at NULLS FIRST)
  WHERE tracking_active AND tracking_provider <> 'manual';
-- One row per tracking number per org. Re-registering the same number would
-- double-count what it carries.
CREATE UNIQUE INDEX IF NOT EXISTS idx_shipments_tracking_unique
  ON public.shipments (organization_id, carrier_code, tracking_number)
  WHERE tracking_number IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_shipments_pro_unique
  ON public.shipments (organization_id, carrier_code, pro_number)
  WHERE pro_number IS NOT NULL;

ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view shipments" ON public.shipments;
CREATE POLICY "Members can view shipments"
  ON public.shipments FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can insert shipments" ON public.shipments;
CREATE POLICY "Members can insert shipments"
  ON public.shipments FOR INSERT TO authenticated
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can update shipments" ON public.shipments;
CREATE POLICY "Members can update shipments"
  ON public.shipments FOR UPDATE TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id))
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

-- Same reasoning as receipts: a shipment record is evidence in a freight claim.
DROP POLICY IF EXISTS "Admin can delete shipments" ON public.shipments;
CREATE POLICY "Admin can delete shipments"
  ON public.shipments FOR DELETE TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]));

DROP TRIGGER IF EXISTS set_shipments_updated_at ON public.shipments;
CREATE TRIGGER set_shipments_updated_at
  BEFORE UPDATE ON public.shipments
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- shipment_lines
-- ============================================================================
-- What the vendor says is on the truck: a claim off a packing list, recounted
-- at receiving. Free text; bid_line_id (FK added with bid_lines) ties it to the
-- won proposal when known.
CREATE TABLE IF NOT EXISTS public.shipment_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  shipment_id uuid NOT NULL,
  description text NOT NULL CHECK (btrim(description) <> ''),
  quantity numeric NOT NULL CHECK (quantity > 0),
  bid_line_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  FOREIGN KEY (shipment_id, organization_id) REFERENCES public.shipments(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_shipment_lines_shipment
  ON public.shipment_lines (shipment_id);
CREATE INDEX IF NOT EXISTS idx_shipment_lines_bid_line
  ON public.shipment_lines (bid_line_id) WHERE bid_line_id IS NOT NULL;

ALTER TABLE public.shipment_lines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view shipment lines" ON public.shipment_lines;
CREATE POLICY "Members can view shipment lines"
  ON public.shipment_lines FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can insert shipment lines" ON public.shipment_lines;
CREATE POLICY "Members can insert shipment lines"
  ON public.shipment_lines FOR INSERT TO authenticated
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can update shipment lines" ON public.shipment_lines;
CREATE POLICY "Members can update shipment lines"
  ON public.shipment_lines FOR UPDATE TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id))
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Admin can delete shipment lines" ON public.shipment_lines;
CREATE POLICY "Admin can delete shipment lines"
  ON public.shipment_lines FOR DELETE TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]));

DROP TRIGGER IF EXISTS set_shipment_lines_updated_at ON public.shipment_lines;
CREATE TRIGGER set_shipment_lines_updated_at
  BEFORE UPDATE ON public.shipment_lines
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- shipment_tracking_events  (carrier scans)
-- ============================================================================
-- The scan history, exactly as the carrier reported it. Append-only and never
-- edited: this is the record a freight claim is argued from, and the moment
-- someone can tidy it up it stops being evidence.
--
-- `checkpoint_key` exists because providers re-send the whole scan history on
-- every poll. Without a dedup key a shipment polled hourly for three weeks
-- accumulates five hundred copies of the same pickup scan.
CREATE TABLE IF NOT EXISTS public.shipment_tracking_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  shipment_id uuid NOT NULL,

  occurred_at timestamptz NOT NULL,
  status text,
  message text,
  location text,

  -- Stable identity for one scan: status + timestamp + location, hashed by the
  -- caller. Uniqueness is what makes a re-poll idempotent.
  checkpoint_key text NOT NULL,

  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT shipment_tracking_events_unique UNIQUE (shipment_id, checkpoint_key),
  FOREIGN KEY (shipment_id, organization_id) REFERENCES public.shipments(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_shipment_tracking_events_shipment
  ON public.shipment_tracking_events (shipment_id, occurred_at DESC);

ALTER TABLE public.shipment_tracking_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view tracking events" ON public.shipment_tracking_events;
CREATE POLICY "Members can view tracking events"
  ON public.shipment_tracking_events FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

-- Carrier scans are written by the tracking functions under the service role.
-- No INSERT, UPDATE, or DELETE policy for authenticated users: a scan history
-- a dealer can edit is worth nothing in a claim.

-- ============================================================================
-- receipts  (a truck arrived; what was counted off it)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  -- The shipment being counted, so "carrier says delivered" and "we counted
  -- it" can be compared.
  shipment_id uuid,

  received_date date NOT NULL DEFAULT CURRENT_DATE,

  -- Freight identity. What a claim is filed with.
  carrier text,
  tracking_number text,
  bill_of_lading text,

  notes text,
  received_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  FOREIGN KEY (project_id, organization_id) REFERENCES public.projects(id, organization_id) ON DELETE CASCADE,
  -- The shipment must be on the same job (and so the same organization).
  FOREIGN KEY (shipment_id, project_id) REFERENCES public.shipments(id, project_id) ON DELETE SET NULL (shipment_id),
  CONSTRAINT receipts_id_org_key UNIQUE (id, organization_id)
);

CREATE INDEX IF NOT EXISTS idx_receipts_project
  ON public.receipts (project_id, received_date DESC);
CREATE INDEX IF NOT EXISTS idx_receipts_shipment
  ON public.receipts (shipment_id) WHERE shipment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_receipts_org
  ON public.receipts (organization_id, received_date DESC);

ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view receipts" ON public.receipts;
CREATE POLICY "Members can view receipts"
  ON public.receipts FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can insert receipts" ON public.receipts;
CREATE POLICY "Members can insert receipts"
  ON public.receipts FOR INSERT TO authenticated
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can update receipts" ON public.receipts;
CREATE POLICY "Members can update receipts"
  ON public.receipts FOR UPDATE TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id))
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

-- Deleting a receipt destroys evidence in a freight claim.
DROP POLICY IF EXISTS "Admin can delete receipts" ON public.receipts;
CREATE POLICY "Admin can delete receipts"
  ON public.receipts FOR DELETE TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]));

DROP TRIGGER IF EXISTS set_receipts_updated_at ON public.receipts;
CREATE TRIGGER set_receipts_updated_at
  BEFORE UPDATE ON public.receipts
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- receipt_lines
-- ============================================================================
-- quantity is USABLE product. Damage is recorded beside it and never counts as
-- received: the job still needs that quantity delivered.
CREATE TABLE IF NOT EXISTS public.receipt_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  receipt_id uuid NOT NULL,
  description text NOT NULL CHECK (btrim(description) <> ''),
  quantity numeric NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  quantity_damaged numeric NOT NULL DEFAULT 0 CHECK (quantity_damaged >= 0),
  damage_notes text,
  bid_line_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT receipt_lines_something_happened
    CHECK (quantity > 0 OR quantity_damaged > 0),
  FOREIGN KEY (receipt_id, organization_id) REFERENCES public.receipts(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_receipt_lines_receipt
  ON public.receipt_lines (receipt_id);
CREATE INDEX IF NOT EXISTS idx_receipt_lines_bid_line
  ON public.receipt_lines (bid_line_id) WHERE bid_line_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_receipt_lines_damaged
  ON public.receipt_lines (organization_id) WHERE quantity_damaged > 0;

ALTER TABLE public.receipt_lines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view receipt lines" ON public.receipt_lines;
CREATE POLICY "Members can view receipt lines"
  ON public.receipt_lines FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can insert receipt lines" ON public.receipt_lines;
CREATE POLICY "Members can insert receipt lines"
  ON public.receipt_lines FOR INSERT TO authenticated
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can update receipt lines" ON public.receipt_lines;
CREATE POLICY "Members can update receipt lines"
  ON public.receipt_lines FOR UPDATE TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id))
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Admin can delete receipt lines" ON public.receipt_lines;
CREATE POLICY "Admin can delete receipt lines"
  ON public.receipt_lines FOR DELETE TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]));

DROP TRIGGER IF EXISTS set_receipt_lines_updated_at ON public.receipt_lines;
CREATE TRIGGER set_receipt_lines_updated_at
  BEFORE UPDATE ON public.receipt_lines
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- work_orders
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.work_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,

  work_order_number text,

  work_type text NOT NULL DEFAULT 'Installation'
    CHECK (work_type IN (
      'Delivery',
      'Installation',
      'Delivery and Installation',
      'Punch',
      'Service',
      'Pickup'
    )),

  status text NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft', 'Scheduled', 'In Progress', 'Complete', 'Cancelled')),

  -- Exactly one of these performs the work.
  crew_id uuid,
  -- Text, not a reference. There is no vendor account to maintain: a
  -- subcontractor is a name on the work order the crew lead reads.
  subcontractor_name text,

  scheduled_start timestamptz,
  scheduled_end timestamptz,
  actual_start timestamptz,
  actual_end timestamptz,

  -- Site, snapshotted. A job site is not always the customer's billing address,
  -- and it must not change under a completed work order.
  site_name text,
  site_address_line1 text,
  site_address_line2 text,
  site_city text,
  site_state text,
  site_postal_code text,
  site_contact_name text,
  site_contact_phone text,

  -- What sinks an install day: dock hours, elevator reservation, COI on file,
  -- union requirements, after-hours access.
  access_notes text,

  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT work_orders_end_after_start
    CHECK (scheduled_end IS NULL OR scheduled_start IS NULL OR scheduled_end > scheduled_start),

  -- Own crew or a subcontractor, never both.
  CONSTRAINT work_orders_one_performer
    CHECK (crew_id IS NULL OR subcontractor_name IS NULL),

  -- A scheduled work order has a time and someone to do it. Draft is where an
  -- incomplete one lives.
  CONSTRAINT work_orders_scheduled_is_complete
    CHECK (
      status <> 'Scheduled'
      OR (scheduled_start IS NOT NULL
          AND scheduled_end IS NOT NULL
          AND (crew_id IS NOT NULL OR subcontractor_name IS NOT NULL))
    ),

  FOREIGN KEY (project_id, organization_id) REFERENCES public.projects(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY (crew_id, organization_id) REFERENCES public.crews(id, organization_id) ON DELETE SET NULL (crew_id),
  CONSTRAINT work_orders_id_org_key UNIQUE (id, organization_id)
);

CREATE INDEX IF NOT EXISTS idx_work_orders_project
  ON public.work_orders (project_id);
-- The scheduling board: everything in a date window for an organization.
CREATE INDEX IF NOT EXISTS idx_work_orders_schedule
  ON public.work_orders (organization_id, scheduled_start)
  WHERE scheduled_start IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_work_orders_crew
  ON public.work_orders (crew_id, scheduled_start) WHERE crew_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_work_orders_number_unique
  ON public.work_orders (organization_id, work_order_number)
  WHERE work_order_number IS NOT NULL;

-- A crew cannot be in two places at once.
--
-- Enforced here rather than in the application because double-booking is the
-- most expensive scheduling mistake a dealer makes -- a crew shows up to a site
-- that is not ready while another job goes uninstalled -- and a check the UI has
-- to remember to run is a check that eventually does not run. Cancelled work
-- orders are excluded so a cancelled booking releases its slot.
ALTER TABLE public.work_orders
  DROP CONSTRAINT IF EXISTS work_orders_no_crew_double_booking;
ALTER TABLE public.work_orders
  ADD CONSTRAINT work_orders_no_crew_double_booking
  EXCLUDE USING gist (
    organization_id WITH =,
    crew_id WITH =,
    tstzrange(scheduled_start, scheduled_end) WITH &&
  )
  WHERE (
    crew_id IS NOT NULL
    AND scheduled_start IS NOT NULL
    AND scheduled_end IS NOT NULL
    AND status <> 'Cancelled'
  );

ALTER TABLE public.work_orders ENABLE ROW LEVEL SECURITY;

-- Field staff need to read and update their own work orders, so this is
-- membership-wide. Cost lives on crews, not here.
DROP POLICY IF EXISTS "Members can view work orders" ON public.work_orders;
CREATE POLICY "Members can view work orders"
  ON public.work_orders FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can insert work orders" ON public.work_orders;
CREATE POLICY "Members can insert work orders"
  ON public.work_orders FOR INSERT TO authenticated
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can update work orders" ON public.work_orders;
CREATE POLICY "Members can update work orders"
  ON public.work_orders FOR UPDATE TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id))
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Admin can delete work orders" ON public.work_orders;
CREATE POLICY "Admin can delete work orders"
  ON public.work_orders FOR DELETE TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]));

DROP TRIGGER IF EXISTS set_work_orders_updated_at ON public.work_orders;
CREATE TRIGGER set_work_orders_updated_at
  BEFORE UPDATE ON public.work_orders
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- work_order_lines  (what this visit installs; a line may span several visits)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.work_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  work_order_id uuid NOT NULL,
  description text NOT NULL CHECK (btrim(description) <> ''),
  quantity numeric NOT NULL CHECK (quantity > 0),
  -- Set when the crew reports back, which may be less than planned.
  completed_quantity numeric CHECK (completed_quantity IS NULL OR completed_quantity >= 0),
  bid_line_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  FOREIGN KEY (work_order_id, organization_id) REFERENCES public.work_orders(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_work_order_lines_work_order
  ON public.work_order_lines (work_order_id);
CREATE INDEX IF NOT EXISTS idx_work_order_lines_bid_line
  ON public.work_order_lines (bid_line_id) WHERE bid_line_id IS NOT NULL;

ALTER TABLE public.work_order_lines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view work order lines" ON public.work_order_lines;
CREATE POLICY "Members can view work order lines"
  ON public.work_order_lines FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can insert work order lines" ON public.work_order_lines;
CREATE POLICY "Members can insert work order lines"
  ON public.work_order_lines FOR INSERT TO authenticated
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can update work order lines" ON public.work_order_lines;
CREATE POLICY "Members can update work order lines"
  ON public.work_order_lines FOR UPDATE TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id))
  WITH CHECK (public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Members can delete work order lines" ON public.work_order_lines;
CREATE POLICY "Members can delete work order lines"
  ON public.work_order_lines FOR DELETE TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));

DROP TRIGGER IF EXISTS set_work_order_lines_updated_at ON public.work_order_lines;
CREATE TRIGGER set_work_order_lines_updated_at
  BEFORE UPDATE ON public.work_order_lines
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- create_*_with_lines
-- ============================================================================
-- Header and lines in one call so a half-written record can't exist.
-- SECURITY INVOKER, so RLS applies. Lines: [{description, quantity, bid_line_id?}].

CREATE OR REPLACE FUNCTION public.create_shipment_with_lines(
  p_shipment jsonb,
  p_lines jsonb DEFAULT '[]'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  v_shipment_id uuid;
  v_org_id uuid := (p_shipment->>'organization_id')::uuid;
BEGIN
  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'organization_id is required';
  END IF;

  INSERT INTO public.shipments (
    organization_id, project_id,
    carrier_code, carrier_name, tracking_number, pro_number, bill_of_lading,
    service_level, ship_date, estimated_delivery_date,
    piece_count, weight_lbs, tracking_provider, notes, created_by
  )
  VALUES (
    v_org_id,
    (p_shipment->>'project_id')::uuid,
    NULLIF(btrim(COALESCE(p_shipment->>'carrier_code', '')), ''),
    NULLIF(btrim(COALESCE(p_shipment->>'carrier_name', '')), ''),
    NULLIF(btrim(COALESCE(p_shipment->>'tracking_number', '')), ''),
    NULLIF(btrim(COALESCE(p_shipment->>'pro_number', '')), ''),
    NULLIF(btrim(COALESCE(p_shipment->>'bill_of_lading', '')), ''),
    NULLIF(btrim(COALESCE(p_shipment->>'service_level', '')), ''),
    NULLIF(p_shipment->>'ship_date', '')::date,
    NULLIF(p_shipment->>'estimated_delivery_date', '')::date,
    NULLIF(p_shipment->>'piece_count', '')::integer,
    NULLIF(p_shipment->>'weight_lbs', '')::numeric,
    COALESCE(NULLIF(p_shipment->>'tracking_provider', ''), 'manual'),
    NULLIF(p_shipment->>'notes', ''),
    auth.uid()
  )
  RETURNING id INTO v_shipment_id;

  IF jsonb_typeof(p_lines) = 'array' THEN
    INSERT INTO public.shipment_lines (organization_id, shipment_id, description, quantity, bid_line_id)
    SELECT v_org_id, v_shipment_id, l->>'description', (l->>'quantity')::numeric,
           NULLIF(l->>'bid_line_id', '')::uuid
    FROM jsonb_array_elements(p_lines) AS t(l);
  END IF;

  RETURN v_shipment_id;
END;
$$;

COMMENT ON FUNCTION public.create_shipment_with_lines(jsonb, jsonb) IS
  'Record a shipment and what the vendor says is on it. Lines are optional: a tracking number with no manifest is still worth watching.';

REVOKE ALL ON FUNCTION public.create_shipment_with_lines(jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_shipment_with_lines(jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_shipment_with_lines(jsonb, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.create_receipt_with_lines(
  p_receipt jsonb,
  p_lines jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  v_receipt_id uuid;
  v_org_id uuid := (p_receipt->>'organization_id')::uuid;
BEGIN
  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'organization_id is required';
  END IF;

  IF jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'A receipt needs at least one line';
  END IF;

  INSERT INTO public.receipts (
    organization_id, project_id, shipment_id, received_date,
    carrier, tracking_number, bill_of_lading, notes, received_by
  )
  VALUES (
    v_org_id,
    (p_receipt->>'project_id')::uuid,
    NULLIF(p_receipt->>'shipment_id', '')::uuid,
    COALESCE(NULLIF(p_receipt->>'received_date', '')::date, CURRENT_DATE),
    NULLIF(p_receipt->>'carrier', ''),
    NULLIF(p_receipt->>'tracking_number', ''),
    NULLIF(p_receipt->>'bill_of_lading', ''),
    NULLIF(p_receipt->>'notes', ''),
    auth.uid()
  )
  RETURNING id INTO v_receipt_id;

  INSERT INTO public.receipt_lines (
    organization_id, receipt_id, description, quantity, quantity_damaged,
    damage_notes, bid_line_id
  )
  SELECT
    v_org_id, v_receipt_id, l->>'description',
    COALESCE((l->>'quantity')::numeric, 0),
    COALESCE((l->>'quantity_damaged')::numeric, 0),
    NULLIF(l->>'damage_notes', ''),
    NULLIF(l->>'bid_line_id', '')::uuid
  FROM jsonb_array_elements(p_lines) AS t(l);

  RETURN v_receipt_id;
END;
$$;

COMMENT ON FUNCTION public.create_receipt_with_lines(jsonb, jsonb) IS
  'Record a delivery and its counted lines. quantity is usable product; damage is recorded beside it and leaves the job still owed.';

REVOKE ALL ON FUNCTION public.create_receipt_with_lines(jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_receipt_with_lines(jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_receipt_with_lines(jsonb, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.create_work_order_with_lines(
  p_work_order jsonb,
  p_lines jsonb DEFAULT '[]'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  v_wo_id uuid;
  v_org_id uuid := (p_work_order->>'organization_id')::uuid;
BEGIN
  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'organization_id is required';
  END IF;

  INSERT INTO public.work_orders (
    organization_id, project_id, work_order_number, work_type,
    status, crew_id, subcontractor_name, scheduled_start, scheduled_end,
    site_name, site_address_line1, site_address_line2, site_city, site_state,
    site_postal_code, site_contact_name, site_contact_phone, access_notes,
    notes, created_by
  )
  VALUES (
    v_org_id,
    (p_work_order->>'project_id')::uuid,
    NULLIF(p_work_order->>'work_order_number', ''),
    COALESCE(NULLIF(p_work_order->>'work_type', ''), 'Installation'),
    COALESCE(NULLIF(p_work_order->>'status', ''), 'Draft'),
    NULLIF(p_work_order->>'crew_id', '')::uuid,
    NULLIF(p_work_order->>'subcontractor_name', ''),
    NULLIF(p_work_order->>'scheduled_start', '')::timestamptz,
    NULLIF(p_work_order->>'scheduled_end', '')::timestamptz,
    NULLIF(p_work_order->>'site_name', ''),
    NULLIF(p_work_order->>'site_address_line1', ''),
    NULLIF(p_work_order->>'site_address_line2', ''),
    NULLIF(p_work_order->>'site_city', ''),
    NULLIF(p_work_order->>'site_state', ''),
    NULLIF(p_work_order->>'site_postal_code', ''),
    NULLIF(p_work_order->>'site_contact_name', ''),
    NULLIF(p_work_order->>'site_contact_phone', ''),
    NULLIF(p_work_order->>'access_notes', ''),
    NULLIF(p_work_order->>'notes', ''),
    auth.uid()
  )
  RETURNING id INTO v_wo_id;

  IF jsonb_typeof(p_lines) = 'array' THEN
    INSERT INTO public.work_order_lines (organization_id, work_order_id, description, quantity, bid_line_id)
    SELECT v_org_id, v_wo_id, l->>'description', (l->>'quantity')::numeric,
           NULLIF(l->>'bid_line_id', '')::uuid
    FROM jsonb_array_elements(p_lines) AS t(l);
  END IF;

  RETURN v_wo_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_work_order_with_lines(jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_work_order_with_lines(jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_work_order_with_lines(jsonb, jsonb) TO service_role;

-- ============================================================================
-- complete_work_order
-- ============================================================================
-- Completed quantities and the status land together. p_completions
-- ([{work_order_line_id, completed_quantity}]) is optional; omitted lines
-- complete as planned.
CREATE OR REPLACE FUNCTION public.complete_work_order(
  p_work_order_id uuid,
  p_completions jsonb DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.work_orders WHERE id = p_work_order_id) THEN
    RAISE EXCEPTION 'Work order not found';
  END IF;

  IF p_completions IS NOT NULL AND jsonb_typeof(p_completions) = 'array' THEN
    UPDATE public.work_order_lines wol
       SET completed_quantity = (c->>'completed_quantity')::numeric
      FROM jsonb_array_elements(p_completions) AS c
     WHERE wol.work_order_id = p_work_order_id
       AND wol.id = (c->>'work_order_line_id')::uuid;
  END IF;

  UPDATE public.work_order_lines
     SET completed_quantity = quantity
   WHERE work_order_id = p_work_order_id
     AND completed_quantity IS NULL;

  UPDATE public.work_orders
     SET status = 'Complete',
         actual_end = COALESCE(actual_end, now())
   WHERE id = p_work_order_id;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_work_order(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_work_order(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_work_order(uuid, jsonb) TO service_role;

-- ============================================================================
-- shipment_progress
-- ============================================================================
-- What a shipment claims to carry against what has been counted off it.
CREATE OR REPLACE VIEW public.shipment_progress
WITH (security_invoker = true) AS
SELECT
  s.id AS shipment_id,
  s.organization_id,
  s.project_id,
  s.tracking_status,
  s.estimated_delivery_date,
  s.delivered_at,
  COALESCE(sl.line_count, 0)     AS line_count,
  COALESCE(sl.qty_shipped, 0)    AS qty_shipped,
  COALESCE(rc.qty_received, 0)   AS qty_received,
  COALESCE(rc.qty_damaged, 0)    AS qty_damaged,
  COALESCE(rc.receipt_count, 0)  AS receipt_count,
  GREATEST(COALESCE(sl.qty_shipped, 0) - COALESCE(rc.qty_received, 0), 0) AS qty_uncounted,
  -- The carrier says it landed and nobody has counted it.
  (s.tracking_status = 'delivered' AND COALESCE(rc.receipt_count, 0) = 0) AS awaiting_receipt
FROM public.shipments s
LEFT JOIN LATERAL (
  SELECT count(*) AS line_count, sum(quantity) AS qty_shipped
  FROM public.shipment_lines WHERE shipment_id = s.id
) sl ON true
LEFT JOIN LATERAL (
  SELECT count(DISTINCT r.id) AS receipt_count,
         sum(rl.quantity) AS qty_received,
         sum(rl.quantity_damaged) AS qty_damaged
  FROM public.receipts r
  JOIN public.receipt_lines rl ON rl.receipt_id = r.id
  WHERE r.shipment_id = s.id
) rc ON true;

GRANT SELECT ON public.shipment_progress TO authenticated;
GRANT SELECT ON public.shipment_progress TO service_role;

-- ============================================================================
-- work_order_schedule  (the scheduling board)
-- ============================================================================
CREATE OR REPLACE VIEW public.work_order_schedule
WITH (security_invoker = true) AS
SELECT
  wo.id AS work_order_id,
  wo.organization_id,
  wo.project_id,
  wo.work_order_number,
  wo.work_type,
  wo.status,
  wo.scheduled_start,
  wo.scheduled_end,
  EXTRACT(epoch FROM (wo.scheduled_end - wo.scheduled_start)) / 3600 AS scheduled_hours,
  wo.crew_id,
  c.name AS crew_name,
  c.size AS crew_size,
  wo.subcontractor_name,
  wo.site_name,
  wo.site_city,
  wo.site_state,
  wo.access_notes,
  (SELECT count(*) FROM public.work_order_lines wol WHERE wol.work_order_id = wo.id) AS line_count,
  -- Crew-hours, the input to labor cost on this visit.
  CASE
    WHEN wo.scheduled_start IS NULL OR wo.scheduled_end IS NULL OR c.id IS NULL THEN NULL
    ELSE (EXTRACT(epoch FROM (wo.scheduled_end - wo.scheduled_start)) / 3600) * c.size
  END AS crew_hours
FROM public.work_orders wo
LEFT JOIN public.crews c ON c.id = wo.crew_id;

GRANT SELECT ON public.work_order_schedule TO authenticated;
GRANT SELECT ON public.work_order_schedule TO service_role;

-- ============================================================================
-- apply_tracking_update
-- ============================================================================
-- The only writer of observed carrier state. Called by the tracking edge
-- functions under the service role, from a poll or a provider webhook.
--
-- SECURITY DEFINER and service-role-only on purpose. Carrier status is the one
-- thing on a shipment that must not be typeable: the instant a person can set
-- 'Delivered' by hand, "delivered" stops meaning "the carrier scanned it" and
-- the whole record becomes unusable in a claim.
--
-- Idempotent. Webhooks retry, polls overlap, and providers replay their full
-- checkpoint history every time; running this twice with the same payload must
-- change nothing.
CREATE OR REPLACE FUNCTION public.apply_tracking_update(
  p_shipment_id uuid,
  p_update jsonb,
  p_checkpoints jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_org_id uuid;
  v_previous_status text;
  v_new_status text;
  v_inserted integer := 0;
BEGIN
  SELECT organization_id, tracking_status
    INTO v_org_id, v_previous_status
  FROM public.shipments
  WHERE id = p_shipment_id;

  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Shipment % not found', p_shipment_id;
  END IF;

  -- An error report leaves the observed status alone. A failed lookup means we
  -- do not know where the freight is -- not that it stopped moving.
  IF p_update ? 'error' AND NULLIF(p_update->>'error', '') IS NOT NULL THEN
    UPDATE public.shipments
    SET tracking_error  = p_update->>'error',
        last_checked_at = now()
    WHERE id = p_shipment_id;

    RETURN jsonb_build_object(
      'shipment_id', p_shipment_id,
      'status', v_previous_status,
      'status_changed', false,
      'checkpoints_added', 0,
      'error', p_update->>'error'
    );
  END IF;

  v_new_status := COALESCE(NULLIF(p_update->>'tracking_status', ''), v_previous_status);

  UPDATE public.shipments
  SET tracking_status         = v_new_status,
      tracking_status_detail  = COALESCE(NULLIF(p_update->>'tracking_status_detail', ''), tracking_status_detail),
      tracking_location       = COALESCE(NULLIF(p_update->>'tracking_location', ''), tracking_location),
      estimated_delivery_date = COALESCE(NULLIF(p_update->>'estimated_delivery_date', '')::date, estimated_delivery_date),
      ship_date               = COALESCE(ship_date, NULLIF(p_update->>'ship_date', '')::date),
      delivered_at            = COALESCE(NULLIF(p_update->>'delivered_at', '')::timestamptz, delivered_at),
      carrier_code            = COALESCE(carrier_code, NULLIF(p_update->>'carrier_code', '')),
      provider_tracking_id    = COALESCE(NULLIF(p_update->>'provider_tracking_id', ''), provider_tracking_id),
      tracking_provider       = COALESCE(NULLIF(p_update->>'tracking_provider', ''), tracking_provider),
      -- A successful read clears whatever the last failure was.
      tracking_error          = NULL,
      last_checked_at         = now(),
      -- Stop polling numbers that have nothing left to say. Delivered
      -- deliberately does NOT stop it: an exception can still land afterwards,
      -- and that is exactly the one worth hearing about.
      tracking_active         = CASE WHEN v_new_status = 'expired' THEN false ELSE tracking_active END
  WHERE id = p_shipment_id;

  IF jsonb_typeof(p_checkpoints) = 'array' AND jsonb_array_length(p_checkpoints) > 0 THEN
    INSERT INTO public.shipment_tracking_events (
      organization_id, shipment_id, occurred_at, status, message, location, checkpoint_key, raw
    )
    SELECT
      v_org_id,
      p_shipment_id,
      (c->>'occurred_at')::timestamptz,
      NULLIF(c->>'status', ''),
      NULLIF(c->>'message', ''),
      NULLIF(c->>'location', ''),
      c->>'checkpoint_key',
      c->'raw'
    FROM jsonb_array_elements(p_checkpoints) AS t(c)
    WHERE c->>'checkpoint_key' IS NOT NULL
      AND NULLIF(c->>'occurred_at', '') IS NOT NULL
    ON CONFLICT (shipment_id, checkpoint_key) DO NOTHING;

    GET DIAGNOSTICS v_inserted = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'shipment_id', p_shipment_id,
    'status', v_new_status,
    'status_changed', v_new_status IS DISTINCT FROM v_previous_status,
    'previous_status', v_previous_status,
    'checkpoints_added', v_inserted
  );
END;
$$;

COMMENT ON FUNCTION public.apply_tracking_update(uuid, jsonb, jsonb) IS
  'Writes observed carrier state and scan history for one shipment. Service role only -- carrier status must never be typeable. Idempotent: safe to replay a webhook or overlap a poll.';

REVOKE ALL ON FUNCTION public.apply_tracking_update(uuid, jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.apply_tracking_update(uuid, jsonb, jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.apply_tracking_update(uuid, jsonb, jsonb) TO service_role;

-- ============================================================================
-- shipments_due_for_tracking
-- ============================================================================
-- Which numbers are worth asking about right now.
--
-- Cadence varies by status because the information does. A shipment sitting at
-- the factory dock will say the same thing for a week; one that is out for
-- delivery changes within the hour and is the one a warehouse needs a person
-- standing by for. Polling everything hourly burns a per-lookup quota on
-- freight nobody is waiting for.
--
-- Delivered shipments keep getting checked for a fortnight, then stop: damage
-- exceptions and re-deliveries land after the delivery scan, and that late
-- exception is the single most expensive thing a dealer can miss.
CREATE OR REPLACE FUNCTION public.shipments_due_for_tracking(p_limit integer DEFAULT 100)
RETURNS TABLE (
  shipment_id uuid,
  organization_id uuid,
  tracking_provider text,
  provider_tracking_id text,
  carrier_code text,
  tracking_number text,
  pro_number text,
  tracking_status text,
  last_checked_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT
    s.id, s.organization_id, s.tracking_provider, s.provider_tracking_id,
    s.carrier_code, s.tracking_number, s.pro_number, s.tracking_status,
    s.last_checked_at
  FROM public.shipments s
  WHERE s.tracking_active
    AND s.tracking_provider <> 'manual'
    -- Nothing left to learn once the freight has been counted onto the dock.
    AND NOT EXISTS (
      SELECT 1 FROM public.shipment_progress sp
      WHERE sp.shipment_id = s.id
        AND sp.qty_shipped > 0
        AND sp.qty_uncounted = 0
    )
    AND (s.delivered_at IS NULL OR s.delivered_at > now() - interval '14 days')
    AND (
      s.last_checked_at IS NULL
      OR s.last_checked_at < now() - CASE s.tracking_status
           WHEN 'out_for_delivery'     THEN interval '1 hour'
           WHEN 'attempt_failed'       THEN interval '2 hours'
           WHEN 'available_for_pickup' THEN interval '4 hours'
           WHEN 'in_transit'           THEN interval '4 hours'
           WHEN 'exception'            THEN interval '6 hours'
           WHEN 'info_received'        THEN interval '12 hours'
           WHEN 'pending'              THEN interval '12 hours'
           WHEN 'delivered'            THEN interval '24 hours'
           ELSE interval '12 hours'
         END
    )
  ORDER BY s.last_checked_at NULLS FIRST
  LIMIT GREATEST(COALESCE(p_limit, 100), 1);
$$;

COMMENT ON FUNCTION public.shipments_due_for_tracking(integer) IS
  'The tracking poller work queue, with a per-status cadence. Service role only.';

REVOKE ALL ON FUNCTION public.shipments_due_for_tracking(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.shipments_due_for_tracking(integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.shipments_due_for_tracking(integer) TO service_role;

-- ============================================================================
-- Scheduled polling
-- ============================================================================
CREATE OR REPLACE FUNCTION public.invoke_refresh_shipment_tracking()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  edge_function_url text;
  service_key text;
  request_id bigint;
BEGIN
  SELECT decrypted_secret INTO service_key
  FROM vault.decrypted_secrets
  WHERE name = 'service_role_key'
  LIMIT 1;

  SELECT decrypted_secret INTO edge_function_url
  FROM vault.decrypted_secrets
  WHERE name = 'edge_functions_base_url'
  LIMIT 1;

  IF edge_function_url IS NULL THEN
    RAISE WARNING 'No edge_functions_base_url in vault; tracking refresh not scheduled';
    RETURN;
  END IF;

  SELECT net.http_post(
    url := edge_function_url || '/refresh-shipment-tracking',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || COALESCE(service_key, '')
    ),
    body := '{"source": "pg_cron"}'::jsonb
  ) INTO request_id;

  RAISE NOTICE 'Invoked refresh-shipment-tracking, request_id: %', request_id;
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'Failed to invoke refresh-shipment-tracking: %', SQLERRM;
END;
$$;

COMMENT ON FUNCTION public.invoke_refresh_shipment_tracking() IS
  'Invokes the refresh-shipment-tracking Edge Function. Called hourly by pg_cron; the per-status cadence in shipments_due_for_tracking decides what each run actually asks about.';

-- Hourly, on the hour. The queue function, not this schedule, is what keeps the
-- provider quota from being spent on freight nobody is waiting for.
SELECT cron.unschedule('refresh-shipment-tracking')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'refresh-shipment-tracking');

SELECT cron.schedule(
  'refresh-shipment-tracking',
  '5 * * * *',
  $$SELECT public.invoke_refresh_shipment_tracking()$$
);

-- ============================================================================
-- Manual delivery
-- ============================================================================
-- Own-truck shipments have no carrier to ask, so a person may assert delivery
-- through mark_manual_delivery(); everywhere else carrier state stays
-- untypeable (the UPDATE policy is column-blind, so a trigger enforces it).

-- ============================================================================
-- Provenance
-- ============================================================================
ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS delivery_recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.shipments.delivery_recorded_by IS
  'Who asserted delivery by hand. NULL means the status came from the carrier. Structural rather than a note in tracking_status_detail, because "is this a scan or a claim" is a question a claim adjuster asks.';

-- ============================================================================
-- Guard: observed carrier state is not typeable
-- ============================================================================
-- Raised only for the roles a browser actually arrives as. SECURITY DEFINER
-- functions run as the owner and are therefore exempt by construction, which is
-- the point: apply_tracking_update and mark_manual_delivery are the two ways
-- through, and both validate for themselves.
CREATE OR REPLACE FUNCTION public.guard_observed_tracking_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.tracking_status IS DISTINCT FROM OLD.tracking_status
     OR NEW.tracking_status_detail IS DISTINCT FROM OLD.tracking_status_detail
     OR NEW.tracking_location IS DISTINCT FROM OLD.tracking_location
     OR NEW.delivered_at IS DISTINCT FROM OLD.delivered_at
     OR NEW.delivery_recorded_by IS DISTINCT FROM OLD.delivery_recorded_by
     OR NEW.last_checked_at IS DISTINCT FROM OLD.last_checked_at
     OR NEW.tracking_error IS DISTINCT FROM OLD.tracking_error
     OR NEW.provider_tracking_id IS DISTINCT FROM OLD.provider_tracking_id
     OR NEW.tracking_provider IS DISTINCT FROM OLD.tracking_provider
  THEN
    RAISE EXCEPTION
      'Carrier-observed tracking state cannot be edited directly. Use mark_manual_delivery() for a carrier with no tracking service.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_observed_tracking ON public.shipments;
CREATE TRIGGER guard_observed_tracking
  BEFORE UPDATE ON public.shipments
  FOR EACH ROW EXECUTE FUNCTION public.guard_observed_tracking_columns();

-- ============================================================================
-- mark_manual_delivery
-- ============================================================================
-- The one door. Manual carriers only, membership checked, idempotent, and
-- reversible -- a NULL timestamp undoes a mis-click rather than leaving someone
-- with a delivered shipment that never arrived and no way back.
--
-- Deliberately NOT a general status setter. 'in_transit' and 'out_for_delivery'
-- on an own truck would be a field somebody has to remember to keep current,
-- and a stale status is worse than no status: the attention rules read it as
-- fact. Delivery is a single terminal assertion, made once, by the person who
-- already knows.
CREATE OR REPLACE FUNCTION public.mark_manual_delivery(
  p_shipment_id uuid,
  p_delivered_at timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_org_id uuid;
  v_provider text;
  v_previous_status text;
  v_new_status text;
BEGIN
  SELECT organization_id, tracking_provider, tracking_status
    INTO v_org_id, v_provider, v_previous_status
  FROM public.shipments
  WHERE id = p_shipment_id;

  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Shipment % not found', p_shipment_id;
  END IF;

  IF NOT public.is_active_member(auth.uid(), v_org_id) THEN
    RAISE EXCEPTION 'Not a member of this organization' USING ERRCODE = '42501';
  END IF;

  -- The whole reason this function can exist. A shipment with a provider has a
  -- carrier to ask, and its status must keep coming from that carrier.
  IF v_provider <> 'manual' THEN
    RAISE EXCEPTION
      'Delivery on a tracked carrier comes from the carrier, not by hand'
      USING ERRCODE = '42501';
  END IF;

  -- NULL undoes. Back to 'pending', which is where a manual shipment sits for
  -- its whole life anyway -- there is no intermediate state to restore.
  v_new_status := CASE WHEN p_delivered_at IS NULL THEN 'pending' ELSE 'delivered' END;

  UPDATE public.shipments
  SET tracking_status       = v_new_status,
      delivered_at          = p_delivered_at,
      delivery_recorded_by  = CASE WHEN p_delivered_at IS NULL THEN NULL ELSE auth.uid() END
  WHERE id = p_shipment_id;

  RETURN jsonb_build_object(
    'shipment_id', p_shipment_id,
    'status', v_new_status,
    'status_changed', v_new_status IS DISTINCT FROM v_previous_status,
    'delivered_at', p_delivered_at
  );
END;
$$;

COMMENT ON FUNCTION public.mark_manual_delivery(uuid, timestamptz) IS
  'Assert delivery on a carrier with no tracking service (own truck, delivery agent). Manual shipments only; records who asserted it. Pass NULL to undo.';

REVOKE ALL ON FUNCTION public.mark_manual_delivery(uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_manual_delivery(uuid, timestamptz) TO authenticated;

-- ============================================================================
-- change_orders
-- ============================================================================
-- An event on a won proposal, not a bid status (design §20): it starts a new
-- version from the signed one (from_version_id -> to_version_id) and has its
-- own small lifecycle. Deltas are computed from the two versions, in cents.
-- bid / bid_version foreign keys are added by the bids migration. project_id
-- and the numeric sell_delta/cost_delta remain for project-only change orders.
CREATE TABLE IF NOT EXISTS public.change_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid,
  bid_id uuid,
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
    CHECK (project_id IS NOT NULL OR bid_id IS NOT NULL),
  CONSTRAINT change_orders_answered_has_date
    CHECK (status NOT IN ('signed', 'declined') OR responded_at IS NOT NULL),
  -- Versions only make sense on a bid; the bids migration ties them to it.
  CONSTRAINT change_orders_versions_need_bid
    CHECK ((from_version_id IS NULL AND to_version_id IS NULL) OR bid_id IS NOT NULL),
  FOREIGN KEY (project_id, organization_id) REFERENCES public.projects(id, organization_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_change_orders_project
  ON public.change_orders (project_id, requested_at DESC) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_change_orders_bid
  ON public.change_orders (bid_id) WHERE bid_id IS NOT NULL;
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

-- ============================================================================
-- project_activity
-- ============================================================================
-- Notes plus system events derived from the tables that hold them, so the
-- feed can't drift. reference_type/id let the UI link to the thing.
CREATE OR REPLACE VIEW public.project_activity
WITH (security_invoker = true) AS
SELECT
  n.project_id, n.organization_id,
  n.created_at                                   AS occurred_at,
  'note'::text                                   AS kind,
  CASE WHEN n.is_pinned THEN 'Pinned note' ELSE 'Note' END AS title,
  n.body                                         AS detail,
  n.created_by                                   AS actor_id,
  'project_note'::text                           AS reference_type,
  n.id                                           AS reference_id,
  n.is_pinned                                    AS is_pinned
FROM public.project_notes n

UNION ALL

SELECT
  s.project_id, s.organization_id,
  s.created_at, 'shipment',
  'Shipment recorded' || COALESCE(' · ' || COALESCE(s.carrier_name, s.carrier_code), ''),
  COALESCE(s.tracking_number, s.pro_number, 'No tracking number'),
  s.created_by, 'shipment', s.id, false
FROM public.shipments s

UNION ALL

SELECT
  r.project_id, r.organization_id,
  r.created_at, 'delivery',
  'Delivery received' || COALESCE(' from ' || r.carrier, ''),
  (SELECT sum(rl.quantity)::text || ' received'
          || CASE WHEN sum(rl.quantity_damaged) > 0
                  THEN ', ' || sum(rl.quantity_damaged)::text || ' damaged'
                  ELSE '' END
   FROM public.receipt_lines rl WHERE rl.receipt_id = r.id),
  r.received_by, 'receipt', r.id, false
FROM public.receipts r

UNION ALL

SELECT
  co.project_id, co.organization_id,
  co.created_at, 'change_order',
  'Change order ' || co.status || COALESCE(' · ' || co.change_order_number, ''),
  co.title
    || CASE
         WHEN co.sell_delta_cents IS NOT NULL
           THEN ' · ' || to_char(co.sell_delta_cents / 100.0, 'FM999,999,990.00')
         WHEN co.sell_delta IS NOT NULL
           THEN ' · ' || to_char(co.sell_delta, 'FM999,999,990.00')
         ELSE ' · not yet priced'
       END,
  co.created_by, 'change_order', co.id, false
FROM public.change_orders co
WHERE co.project_id IS NOT NULL

UNION ALL

SELECT
  wo.project_id, wo.organization_id,
  COALESCE(wo.actual_end, wo.updated_at), 'work_order',
  'Work order ' || lower(wo.status),
  COALESCE(wo.work_order_number, wo.work_type) || COALESCE(' · ' || wo.site_name, ''),
  NULL::uuid, 'work_order', wo.id, false
FROM public.work_orders wo
WHERE wo.status IN ('Complete', 'Cancelled');

GRANT SELECT ON public.project_activity TO authenticated;
GRANT SELECT ON public.project_activity TO service_role;

-- ============================================================================
-- project_progress
-- ============================================================================
-- Where the job is, from evidence, beside the Kanban column it was dragged to.
-- Stage is the LATEST thing that happened: Won -> Awaiting delivery ->
-- Receiving -> Installing -> Ready to bill (every live work order complete).
CREATE OR REPLACE VIEW public.project_progress
WITH (security_invoker = true) AS
WITH shipped AS (
  SELECT s.project_id,
         count(DISTINCT s.id)      AS shipment_count,
         -- Neither delivered by the carrier nor counted on a receipt.
         count(DISTINCT s.id) FILTER (
           WHERE s.tracking_status <> 'delivered'
             AND NOT EXISTS (SELECT 1 FROM public.receipts r WHERE r.shipment_id = s.id)
         )                         AS shipments_open,
         sum(sl.quantity)          AS qty_shipped
  FROM public.shipments s
  LEFT JOIN public.shipment_lines sl ON sl.shipment_id = s.id
  GROUP BY s.project_id
),
received AS (
  SELECT r.project_id,
         count(DISTINCT r.id)      AS receipt_count,
         sum(rl.quantity)          AS qty_received,
         sum(rl.quantity_damaged)  AS qty_damaged
  FROM public.receipts r
  LEFT JOIN public.receipt_lines rl ON rl.receipt_id = r.id
  GROUP BY r.project_id
),
work AS (
  SELECT project_id,
         count(*) FILTER (WHERE status <> 'Cancelled')                 AS work_order_count,
         count(*) FILTER (WHERE status = 'Complete')                   AS work_orders_complete,
         count(*) FILTER (WHERE status IN ('Scheduled', 'In Progress')) AS work_orders_active,
         count(*) FILTER (WHERE status NOT IN ('Complete', 'Cancelled')) AS work_orders_open
  FROM public.work_orders
  GROUP BY project_id
),
installed AS (
  SELECT wo.project_id, sum(wol.completed_quantity) AS qty_installed
  FROM public.work_orders wo
  JOIN public.work_order_lines wol ON wol.work_order_id = wo.id
  WHERE wo.status = 'Complete'
  GROUP BY wo.project_id
),
changes AS (
  SELECT project_id,
         count(*) FILTER (WHERE status IN ('open', 'sent'))       AS open_change_orders,
         sum(sell_delta_cents) FILTER (WHERE status = 'signed')   AS signed_change_cents
  FROM public.change_orders
  WHERE project_id IS NOT NULL
  GROUP BY project_id
),
tasks AS (
  -- Board slug 'done'; legacy 'Done' kept for unconverted rows.
  SELECT project_id, count(*) FILTER (WHERE status NOT IN ('done', 'Done')) AS open_tasks
  FROM public.project_tasks
  GROUP BY project_id
)
SELECT
  pr.id AS project_id,
  pr.organization_id,
  pr.workflow_status,

  COALESCE(sh.shipment_count, 0)       AS shipment_count,
  COALESCE(sh.qty_shipped, 0)          AS qty_shipped,
  COALESCE(rc.receipt_count, 0)        AS receipt_count,
  COALESCE(rc.qty_received, 0)         AS qty_received,
  COALESCE(rc.qty_damaged, 0)          AS qty_damaged,
  COALESCE(w.work_order_count, 0)      AS work_order_count,
  COALESCE(i.qty_installed, 0)         AS qty_installed,
  COALESCE(c.open_change_orders, 0)    AS open_change_orders,
  c.signed_change_cents,
  COALESCE(t.open_tasks, 0)            AS open_tasks,
  COALESCE(sh.shipments_open, 0)       AS shipments_open,
  COALESCE(w.work_orders_open, 0)      AS work_orders_open,

  CASE
    WHEN COALESCE(w.work_order_count, 0) > 0
     AND w.work_orders_complete = w.work_order_count         THEN 'Ready to bill'
    WHEN COALESCE(w.work_orders_active, 0) > 0
      OR COALESCE(w.work_orders_complete, 0) > 0            THEN 'Installing'
    WHEN COALESCE(rc.receipt_count, 0) > 0                   THEN 'Receiving'
    WHEN COALESCE(sh.shipment_count, 0) > 0                  THEN 'Awaiting delivery'
    ELSE 'Won'
  END AS stage

FROM public.projects pr
LEFT JOIN shipped   sh ON sh.project_id = pr.id
LEFT JOIN received  rc ON rc.project_id = pr.id
LEFT JOIN work      w  ON w.project_id  = pr.id
LEFT JOIN installed i  ON i.project_id  = pr.id
LEFT JOIN changes   c  ON c.project_id  = pr.id
LEFT JOIN tasks     t  ON t.project_id  = pr.id;

GRANT SELECT ON public.project_progress TO authenticated;
GRANT SELECT ON public.project_progress TO service_role;

-- Never called; removed rather than left implying cost was protected.
DROP FUNCTION IF EXISTS public.can_view_cost(uuid, uuid);

