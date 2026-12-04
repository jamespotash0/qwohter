-- Tenant guards for proposal quoting: composite FKs so children can't point at another org's
-- proposal/variation, same-org customer refs on proposals (with display copies), the shared
-- customer find-or-create, and RPCs instead of open proposal_files UPDATE.

DO $$ BEGIN
  -- id is the primary key, so this only adds an index; legacy rows are unaffected.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposals_id_org_key') THEN
    ALTER TABLE public.proposals ADD CONSTRAINT proposals_id_org_key UNIQUE (id, organization_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_variations_id_org_key') THEN
    ALTER TABLE public.proposal_variations ADD CONSTRAINT proposal_variations_id_org_key UNIQUE (id, organization_id);
  END IF;
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['proposal_variations','proposal_files','proposal_lines','proposal_versions','proposal_messages'] LOOP
    EXECUTE format('ALTER TABLE public.%1$s DROP CONSTRAINT IF EXISTS %1$s_proposal_id_fkey', t);
    EXECUTE format('ALTER TABLE public.%1$s DROP CONSTRAINT IF EXISTS %1$s_proposal_org_fkey', t);
    EXECUTE format('ALTER TABLE public.%1$s ADD CONSTRAINT %1$s_proposal_org_fkey FOREIGN KEY (proposal_id, organization_id) REFERENCES public.proposals(id, organization_id) ON DELETE CASCADE', t);
  END LOOP;
END $$;

-- A change order belongs to its proposal's organization (design §20).
ALTER TABLE public.change_orders DROP CONSTRAINT IF EXISTS change_orders_proposal_org_fkey;
ALTER TABLE public.change_orders ADD CONSTRAINT change_orders_proposal_org_fkey
  FOREIGN KEY (proposal_id, organization_id) REFERENCES public.proposals(id, organization_id) ON DELETE CASCADE;

ALTER TABLE public.proposal_lines DROP CONSTRAINT IF EXISTS proposal_lines_variation_id_fkey;
ALTER TABLE public.proposal_lines DROP CONSTRAINT IF EXISTS proposal_lines_variation_org_fkey;
ALTER TABLE public.proposal_lines ADD CONSTRAINT proposal_lines_variation_org_fkey
  FOREIGN KEY (variation_id, organization_id) REFERENCES public.proposal_variations(id, organization_id) ON DELETE CASCADE;
-- SET NULL on the column only: nulling organization_id would violate NOT NULL.
ALTER TABLE public.proposal_files DROP CONSTRAINT IF EXISTS proposal_files_variation_id_fkey;
ALTER TABLE public.proposal_files DROP CONSTRAINT IF EXISTS proposal_files_variation_org_fkey;
ALTER TABLE public.proposal_files ADD CONSTRAINT proposal_files_variation_org_fkey
  FOREIGN KEY (variation_id, organization_id) REFERENCES public.proposal_variations(id, organization_id) ON DELETE SET NULL (variation_id);

-- Contact and company must be the proposal's own org's. client_name / client_company become a
-- display copy of them, so legacy screens and exports keep working. Legacy rows never set either.
CREATE OR REPLACE FUNCTION public.proposals_customer_refs() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v text;
BEGIN
  IF NEW.contact_id IS NOT NULL THEN
    SELECT full_name INTO v FROM public.contacts WHERE id = NEW.contact_id AND organization_id = NEW.organization_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'contact_id belongs to another organization'; END IF;
    NEW.client_name := v;
  END IF;
  IF NEW.company_id IS NOT NULL THEN
    SELECT name INTO v FROM public.companies WHERE id = NEW.company_id AND organization_id = NEW.organization_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'company_id belongs to another organization'; END IF;
    NEW.client_company := v;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS proposals_customer_refs ON public.proposals;
CREATE TRIGGER proposals_customer_refs BEFORE INSERT OR UPDATE OF contact_id, company_id, organization_id ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.proposals_customer_refs();

-- One way to turn a typed customer into CRM rows. Company: by name, else created. Contact: an email matches
-- any of a contact's emails (case-insensitive); otherwise by full name (trimmed, case-insensitive), within the
-- given company when there is one, and with an email only among contacts that have none (it's added to them;
-- a same-name contact with another email is a different person): exactly one match links it, none creates one, two or more create a new one
-- and report ambiguous/matches so the caller can say "there are 2 John Smiths". Invoker rights: RLS applies.
-- Dropped first because the OUT columns grew; the function is new in this release.
DROP FUNCTION IF EXISTS public.find_or_create_customer(uuid, text, text, text);
CREATE FUNCTION public.find_or_create_customer(
  p_org uuid, p_name text DEFAULT NULL, p_email text DEFAULT NULL, p_company text DEFAULT NULL,
  OUT contact_id uuid, OUT company_id uuid, OUT ambiguous boolean, OUT matches integer)
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  n text := nullif(btrim(p_name), '');
  e text := nullif(lower(btrim(p_email)), '');
  c text := nullif(btrim(p_company), '');
BEGIN
  ambiguous := false;
  matches := 0;
  IF (SELECT auth.uid()) IS NOT NULL AND NOT public.is_active_member((SELECT auth.uid()), p_org) THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  -- Two proposals naming the same new customer at once would otherwise create it twice.
  PERFORM pg_advisory_xact_lock(hashtext('customer:' || p_org::text));

  IF c IS NOT NULL THEN
    SELECT co.id INTO company_id FROM public.companies co
     WHERE co.organization_id = p_org AND lower(btrim(co.name)) = lower(c) ORDER BY co.created_at, co.id LIMIT 1;
    IF company_id IS NULL THEN
      INSERT INTO public.companies (organization_id, name, created_by) VALUES (p_org, c, (SELECT auth.uid()))
      RETURNING id INTO company_id;
    END IF;
  END IF;

  IF e IS NOT NULL THEN
    SELECT ct.id INTO contact_id FROM public.contacts ct
     WHERE ct.organization_id = p_org AND EXISTS (SELECT 1 FROM unnest(ct.emails) x WHERE lower(btrim(x)) = e)
     ORDER BY ct.created_at, ct.id LIMIT 1;
  END IF;
  IF contact_id IS NULL AND n IS NOT NULL THEN
    SELECT count(*)::int, min(ct.id::text)::uuid INTO matches, contact_id FROM public.contacts ct
     WHERE ct.organization_id = p_org AND lower(btrim(ct.full_name)) = lower(n)
       AND (find_or_create_customer.company_id IS NULL OR ct.company_id = find_or_create_customer.company_id)
       AND (e IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(ct.emails) x WHERE btrim(x) <> ''));
    IF matches > 1 THEN
      ambiguous := true;
      contact_id := NULL;
    ELSIF contact_id IS NOT NULL AND e IS NOT NULL THEN
      UPDATE public.contacts SET emails = ARRAY[e] WHERE id = contact_id;
    END IF;
  END IF;
  IF contact_id IS NULL AND (n IS NOT NULL OR e IS NOT NULL) THEN
    INSERT INTO public.contacts (organization_id, full_name, emails, company_id, company_name, created_by)
    VALUES (p_org, coalesce(n, e), CASE WHEN e IS NULL THEN '{}'::text[] ELSE ARRAY[e] END, company_id, c, (SELECT auth.uid()))
    RETURNING id INTO contact_id;
  ELSIF contact_id IS NOT NULL AND company_id IS NOT NULL THEN
    -- Fill a missing link only; an existing contact's company is the dealer's to change.
    UPDATE public.contacts ct SET company_id = find_or_create_customer.company_id, company_name = coalesce(ct.company_name, c)
     WHERE ct.id = contact_id AND ct.company_id IS NULL;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.find_or_create_customer(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_or_create_customer(uuid, text, text, text) TO authenticated, service_role;

DROP POLICY IF EXISTS "Members can update proposal_files" ON public.proposal_files;

CREATE OR REPLACE FUNCTION public.accept_proposal_file_difference(p_document_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE org uuid;
BEGIN
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN RAISE EXCEPTION 'reason required'; END IF;
  SELECT organization_id INTO org FROM public.proposal_files WHERE id = p_document_id;
  IF org IS NULL OR NOT public.is_active_member((SELECT auth.uid()), org) THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  UPDATE public.proposal_files
  SET check_result = COALESCE(check_result, '{}'::jsonb) || jsonb_build_object(
    'accepted_by', (SELECT auth.uid()), 'accepted_reason', p_reason, 'accepted_at', now())
  WHERE id = p_document_id;
END $$;

CREATE OR REPLACE FUNCTION public.set_proposal_file_kind(p_document_id uuid, p_kind text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE org uuid;
BEGIN
  SELECT organization_id INTO org FROM public.proposal_files WHERE id = p_document_id;
  IF org IS NULL OR NOT public.is_active_member((SELECT auth.uid()), org) THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  -- The kind CHECK constraint rejects invalid values.
  UPDATE public.proposal_files SET kind = p_kind, kind_confirmed = true WHERE id = p_document_id;
END $$;

REVOKE ALL ON FUNCTION public.accept_proposal_file_difference(uuid, text), public.set_proposal_file_kind(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_proposal_file_difference(uuid, text), public.set_proposal_file_kind(uuid, text) TO authenticated;
