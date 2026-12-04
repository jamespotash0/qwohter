-- Proposal foundations (push 1): companies, contacts.company_id, attachments and the document-number
-- counter. companies/attachments/contacts.company_id already exist on production; everything here is
-- IF NOT EXISTS or a widened CHECK, so it's a no-op there apart from the new values and the function.

-- ============================================================================
-- Same-organization keys
-- ============================================================================
-- Back-office rows reference their parents by (id, organization_id), so a row
-- can never point at another organization's job. Same pattern as the proposal tables.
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

-- A contact can be just a name (a customer typed into a proposal); loosening only.
ALTER TABLE public.contacts DROP CONSTRAINT IF EXISTS contacts_emails_not_empty;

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

-- Stated apart from the table. Production's values (including the ordering-era ones) stay allowed:
-- narrowing waits for supabase/cleanup/. Quote files are entity_type 'proposal'.
ALTER TABLE public.attachments DROP CONSTRAINT IF EXISTS attachments_entity_type_check;
ALTER TABLE public.attachments ADD CONSTRAINT attachments_entity_type_check
  CHECK (entity_type IN ('project', 'proposal', 'company', 'receipt', 'work_order', 'site_visit', 'punch_item',
    'sales_order', 'order_line', 'vendor_po', 'acknowledgment', 'vendor'));
ALTER TABLE public.attachments DROP CONSTRAINT IF EXISTS attachments_document_type_check;
ALTER TABLE public.attachments ADD CONSTRAINT attachments_document_type_check
  CHECK (document_type IN ('packing_slip', 'bill_of_lading', 'damage_photo', 'vendor_invoice',
    'customer_invoice', 'quote', 'proposal', 'drawing', 'specification', 'spec_file',
    'photo', 'contract', 'other', 'sif', 'spreadsheet', 'request', 'acknowledgment'));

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

