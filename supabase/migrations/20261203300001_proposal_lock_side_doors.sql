-- Close the lock's side doors: rows can't move between proposals, a change order only opens a won
-- proposal, failed uploads don't block their own replacement, and line_no is backfilled in quote order.

-- Quote-flow proposals only: Rejected is always locked; Won or Paid is locked unless a change order is open.
CREATE OR REPLACE FUNCTION public.proposal_is_locked(p uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.proposals WHERE id = p AND flow = 'quote' AND (status = 'Rejected'
    OR (status IN ('Won', 'Paid')
      AND NOT EXISTS (SELECT 1 FROM public.change_orders WHERE proposal_id = p AND status = 'open'))));
$$;

-- UPDATE checks both sides, so a row can't leave a locked proposal either. An ON DELETE SET NULL from deleting a
-- user, attachment or profile passes: it runs inside the FK trigger (depth > 1) and only nulls a reference.
-- A direct UPDATE (depth 1) never gets that pass.
CREATE OR REPLACE FUNCTION public.proposal_lock_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND pg_trigger_depth() > 1 AND NOT EXISTS (
       SELECT 1 FROM jsonb_each(to_jsonb(NEW)) n JOIN jsonb_each(to_jsonb(OLD)) o USING (key)
        WHERE n.value IS DISTINCT FROM o.value
          AND NOT (n.value = 'null'::jsonb AND n.key IN (
            'created_by', 'attachment_id', 'manufacturer_profile_id', 'source_document_id',
            'supersedes_line_id', 'parent_id', 'message_id'))) THEN
    RETURN NEW;
  END IF;
  IF (TG_OP <> 'INSERT' AND public.proposal_is_locked(OLD.proposal_id)) OR (TG_OP <> 'DELETE' AND public.proposal_is_locked(NEW.proposal_id)) THEN
    RAISE EXCEPTION 'This proposal is locked (won/rejected).' USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

-- A quote proposal leaves Won, Paid or Rejected only through an open change order (Won -> Paid stays locked,
-- so it's allowed). flow is set on insert and never changes, either way. Legacy statuses are untouched.
CREATE OR REPLACE FUNCTION public.proposal_status_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.flow IS DISTINCT FROM OLD.flow THEN
    RAISE EXCEPTION 'A proposal''s flow cannot change.' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.flow = 'quote' AND OLD.status IN ('Won', 'Paid', 'Rejected') AND NEW.status IS DISTINCT FROM OLD.status
     AND NOT (OLD.status = 'Won' AND NEW.status = 'Paid')
     AND NOT EXISTS (SELECT 1 FROM public.change_orders WHERE proposal_id = OLD.id AND status = 'open') THEN
    RAISE EXCEPTION 'This proposal is locked (won/rejected).' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS proposals_status_guard ON public.proposals;
CREATE TRIGGER proposals_status_guard BEFORE UPDATE OF status, flow ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.proposal_status_guard();

CREATE OR REPLACE FUNCTION public.proposal_child_keeps_proposal() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.proposal_id IS DISTINCT FROM OLD.proposal_id THEN RAISE EXCEPTION 'A row cannot move to another proposal.'; END IF;
  RETURN NEW;
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['proposal_lines','proposal_files','proposal_variations','proposal_versions'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %1$s_keeps_proposal ON public.%1$s', t);
    EXECUTE format('CREATE TRIGGER %1$s_keeps_proposal BEFORE UPDATE OF proposal_id ON public.%1$s FOR EACH ROW EXECUTE FUNCTION public.proposal_child_keeps_proposal()', t);
  END LOOP;
END $$;

-- A change order is how a won proposal gets revised; on any other it would just unlock it.
CREATE OR REPLACE FUNCTION public.change_order_needs_won_proposal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.proposal_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.proposal_id IS DISTINCT FROM OLD.proposal_id OR (NEW.status = 'open' AND OLD.status <> 'open'))
     AND NOT EXISTS (SELECT 1 FROM public.proposals WHERE id = NEW.proposal_id AND status = 'Won') THEN
    RAISE EXCEPTION 'A change order needs a won proposal.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS change_orders_need_won_proposal ON public.change_orders;
CREATE TRIGGER change_orders_need_won_proposal BEFORE INSERT OR UPDATE ON public.change_orders
  FOR EACH ROW EXECUTE FUNCTION public.change_order_needs_won_proposal();

-- Failed reads don't count as the file being on the proposal, so the re-upload can land before the old row goes.
CREATE UNIQUE INDEX IF NOT EXISTS proposal_files_proposal_sha_live_key
  ON public.proposal_files (proposal_id, sha256) WHERE status <> 'failed';

-- Re-number in quote order (source row/record when known). Triggers off so locked proposals and updated_at are untouched.
ALTER TABLE public.proposal_lines DISABLE TRIGGER proposal_lines_lock;
ALTER TABLE public.proposal_lines DISABLE TRIGGER set_proposal_lines_updated_at;
UPDATE public.proposal_lines l SET line_no = n.rn
FROM (SELECT id, row_number() OVER (
        PARTITION BY proposal_id, source_document_id
        ORDER BY (CASE WHEN coalesce(source_ref->>'row', source_ref->>'record') ~ '^\d+$'
                       THEN coalesce(source_ref->>'row', source_ref->>'record')::int END) NULLS LAST, created_at, id) AS rn
      FROM public.proposal_lines) n
WHERE l.id = n.id;
ALTER TABLE public.proposal_lines ENABLE TRIGGER set_proposal_lines_updated_at;
ALTER TABLE public.proposal_lines ENABLE TRIGGER proposal_lines_lock;

-- Only the triggers need it.
REVOKE EXECUTE ON FUNCTION public.proposal_is_locked(uuid) FROM PUBLIC, anon, authenticated;
