-- Tenant guards for bids: composite FKs so children can't point at another org's bid/variation,
-- a trigger for bids' contact/company/project refs, and RPCs instead of open bid_documents UPDATE.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bids_id_org_key') THEN
    ALTER TABLE public.bids ADD CONSTRAINT bids_id_org_key UNIQUE (id, organization_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bid_variations_id_org_key') THEN
    ALTER TABLE public.bid_variations ADD CONSTRAINT bid_variations_id_org_key UNIQUE (id, organization_id);
  END IF;
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['bid_variations','bid_documents','bid_lines','bid_versions','bid_messages'] LOOP
    EXECUTE format('ALTER TABLE public.%1$s DROP CONSTRAINT IF EXISTS %1$s_bid_id_fkey', t);
    EXECUTE format('ALTER TABLE public.%1$s DROP CONSTRAINT IF EXISTS %1$s_bid_org_fkey', t);
    EXECUTE format('ALTER TABLE public.%1$s ADD CONSTRAINT %1$s_bid_org_fkey FOREIGN KEY (bid_id, organization_id) REFERENCES public.bids(id, organization_id) ON DELETE CASCADE', t);
  END LOOP;
END $$;

-- A change order belongs to its bid's organization (design §20).
ALTER TABLE public.change_orders DROP CONSTRAINT IF EXISTS change_orders_bid_org_fkey;
ALTER TABLE public.change_orders ADD CONSTRAINT change_orders_bid_org_fkey
  FOREIGN KEY (bid_id, organization_id) REFERENCES public.bids(id, organization_id) ON DELETE CASCADE;

ALTER TABLE public.bid_lines DROP CONSTRAINT IF EXISTS bid_lines_variation_id_fkey;
ALTER TABLE public.bid_lines DROP CONSTRAINT IF EXISTS bid_lines_variation_org_fkey;
ALTER TABLE public.bid_lines ADD CONSTRAINT bid_lines_variation_org_fkey
  FOREIGN KEY (variation_id, organization_id) REFERENCES public.bid_variations(id, organization_id) ON DELETE CASCADE;
-- SET NULL on the column only: nulling organization_id would violate NOT NULL.
ALTER TABLE public.bid_documents DROP CONSTRAINT IF EXISTS bid_documents_variation_id_fkey;
ALTER TABLE public.bid_documents DROP CONSTRAINT IF EXISTS bid_documents_variation_org_fkey;
ALTER TABLE public.bid_documents ADD CONSTRAINT bid_documents_variation_org_fkey
  FOREIGN KEY (variation_id, organization_id) REFERENCES public.bid_variations(id, organization_id) ON DELETE SET NULL (variation_id);

CREATE OR REPLACE FUNCTION public.bids_refs_same_org() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.contact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.contacts WHERE id = NEW.contact_id AND organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'contact_id belongs to another organization';
  END IF;
  IF NEW.company_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.companies WHERE id = NEW.company_id AND organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'company_id belongs to another organization';
  END IF;
  IF NEW.project_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.projects WHERE id = NEW.project_id AND organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'project_id belongs to another organization';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS bids_refs_same_org ON public.bids;
CREATE TRIGGER bids_refs_same_org BEFORE INSERT OR UPDATE ON public.bids
  FOR EACH ROW EXECUTE FUNCTION public.bids_refs_same_org();

DROP POLICY IF EXISTS "Members can update bid_documents" ON public.bid_documents;

CREATE OR REPLACE FUNCTION public.accept_bid_document_difference(p_document_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE org uuid;
BEGIN
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN RAISE EXCEPTION 'reason required'; END IF;
  SELECT organization_id INTO org FROM public.bid_documents WHERE id = p_document_id;
  IF org IS NULL OR NOT public.is_active_member((SELECT auth.uid()), org) THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  UPDATE public.bid_documents
  SET check_result = COALESCE(check_result, '{}'::jsonb) || jsonb_build_object(
    'accepted_by', (SELECT auth.uid()), 'accepted_reason', p_reason, 'accepted_at', now())
  WHERE id = p_document_id;
END $$;

CREATE OR REPLACE FUNCTION public.set_bid_document_kind(p_document_id uuid, p_kind text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE org uuid;
BEGIN
  SELECT organization_id INTO org FROM public.bid_documents WHERE id = p_document_id;
  IF org IS NULL OR NOT public.is_active_member((SELECT auth.uid()), org) THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  -- The kind CHECK constraint rejects invalid values.
  UPDATE public.bid_documents SET kind = p_kind, kind_confirmed = true WHERE id = p_document_id;
END $$;

REVOKE ALL ON FUNCTION public.accept_bid_document_difference(uuid, text), public.set_bid_document_kind(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_bid_document_difference(uuid, text), public.set_bid_document_kind(uuid, text) TO authenticated;
