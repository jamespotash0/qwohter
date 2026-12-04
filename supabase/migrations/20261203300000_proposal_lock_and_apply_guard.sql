-- Quoting fixes: quote line order, Apply staleness guard, and won/rejected proposals locked in the database (design §21).

-- Lines from one insert share created_at; line_no keeps the quote's order.
ALTER TABLE public.proposal_lines ADD COLUMN IF NOT EXISTS line_no integer;
UPDATE public.proposal_lines l SET line_no = n.rn
FROM (SELECT id, row_number() OVER (PARTITION BY source_document_id ORDER BY created_at, id) AS rn FROM public.proposal_lines) n
WHERE l.id = n.id AND l.line_no IS NULL;

-- What a suggestion was priced against, so Apply can refuse a stale one.
ALTER TABLE public.proposal_messages
  ADD COLUMN IF NOT EXISTS base_version_id uuid,
  ADD COLUMN IF NOT EXISTS proposed_totals jsonb;
ALTER TABLE public.proposal_messages DROP CONSTRAINT IF EXISTS proposal_messages_base_version_fkey;
ALTER TABLE public.proposal_messages ADD CONSTRAINT proposal_messages_base_version_fkey
  FOREIGN KEY (base_version_id, proposal_id) REFERENCES public.proposal_versions(id, proposal_id) ON DELETE SET NULL (base_version_id);
CREATE INDEX IF NOT EXISTS proposal_messages_base_version_idx ON public.proposal_messages (base_version_id);

-- Won or rejected locks the proposal; an open change order is the way to revise it.
-- Only the quoting child tables carry this trigger, so legacy proposals (which have no such rows)
-- and updates to proposals itself are never blocked.
-- SECURITY DEFINER so the check sees the real status whatever the caller's RLS.
-- A cascade from deleting the proposal finds no proposal row and passes.
CREATE OR REPLACE FUNCTION public.proposal_lock_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.proposal_id ELSE NEW.proposal_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM public.proposals WHERE id = p AND status IN ('Won', 'Rejected'))
     AND NOT EXISTS (SELECT 1 FROM public.change_orders WHERE proposal_id = p AND status = 'open') THEN
    RAISE EXCEPTION 'This proposal is locked (won/rejected).' USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['proposal_lines','proposal_files','proposal_variations','proposal_versions'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %1$s_lock ON public.%1$s', t);
    EXECUTE format('CREATE TRIGGER %1$s_lock BEFORE INSERT OR UPDATE OR DELETE ON public.%1$s FOR EACH ROW EXECUTE FUNCTION public.proposal_lock_guard()', t);
  END LOOP;
END $$;
