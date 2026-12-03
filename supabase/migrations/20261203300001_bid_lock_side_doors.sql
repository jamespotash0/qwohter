-- Close the lock's side doors: rows can't move between bids, a change order only opens a won bid,
-- failed uploads don't block their own replacement, and line_no is backfilled in quote order.

-- Lost is always locked; won is locked unless a change order is open.
CREATE OR REPLACE FUNCTION public.bid_is_locked(b uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.bids WHERE id = b AND (status = 'lost' OR (status = 'won'
    AND NOT EXISTS (SELECT 1 FROM public.change_orders WHERE bid_id = b AND status = 'open'))));
$$;

-- UPDATE checks both sides, so a row can't leave a locked bid either.
CREATE OR REPLACE FUNCTION public.bid_lock_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (TG_OP <> 'INSERT' AND public.bid_is_locked(OLD.bid_id)) OR (TG_OP <> 'DELETE' AND public.bid_is_locked(NEW.bid_id)) THEN
    RAISE EXCEPTION 'This proposal is locked (won/rejected).' USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

CREATE OR REPLACE FUNCTION public.bid_child_keeps_bid() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.bid_id IS DISTINCT FROM OLD.bid_id THEN RAISE EXCEPTION 'A row cannot move to another bid.'; END IF;
  RETURN NEW;
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['bid_lines','bid_documents','bid_variations','bid_versions'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %1$s_keeps_bid ON public.%1$s', t);
    EXECUTE format('CREATE TRIGGER %1$s_keeps_bid BEFORE UPDATE OF bid_id ON public.%1$s FOR EACH ROW EXECUTE FUNCTION public.bid_child_keeps_bid()', t);
  END LOOP;
END $$;

-- A change order is how a won proposal gets revised; on any other bid it would just unlock it.
CREATE OR REPLACE FUNCTION public.change_order_needs_won_bid() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.bid_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.bid_id IS DISTINCT FROM OLD.bid_id OR (NEW.status = 'open' AND OLD.status <> 'open'))
     AND NOT EXISTS (SELECT 1 FROM public.bids WHERE id = NEW.bid_id AND status = 'won') THEN
    RAISE EXCEPTION 'A change order needs a won proposal.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS change_orders_need_won_bid ON public.change_orders;
CREATE TRIGGER change_orders_need_won_bid BEFORE INSERT OR UPDATE ON public.change_orders
  FOR EACH ROW EXECUTE FUNCTION public.change_order_needs_won_bid();

-- Failed reads don't count as the file being on the bid, so the re-upload can land before the old row goes.
ALTER TABLE public.bid_documents DROP CONSTRAINT IF EXISTS bid_documents_bid_id_sha256_key;
CREATE UNIQUE INDEX IF NOT EXISTS bid_documents_bid_sha_live_key
  ON public.bid_documents (bid_id, sha256) WHERE status <> 'failed';

-- Re-number in quote order (source row/record when known). Triggers off so locked bids and updated_at are untouched.
ALTER TABLE public.bid_lines DISABLE TRIGGER bid_lines_lock;
ALTER TABLE public.bid_lines DISABLE TRIGGER set_bid_lines_updated_at;
UPDATE public.bid_lines l SET line_no = n.rn
FROM (SELECT id, row_number() OVER (
        PARTITION BY bid_id, source_document_id
        ORDER BY (CASE WHEN coalesce(source_ref->>'row', source_ref->>'record') ~ '^\d+$'
                       THEN coalesce(source_ref->>'row', source_ref->>'record')::int END) NULLS LAST, created_at, id) AS rn
      FROM public.bid_lines) n
WHERE l.id = n.id;
ALTER TABLE public.bid_lines ENABLE TRIGGER set_bid_lines_updated_at;
ALTER TABLE public.bid_lines ENABLE TRIGGER bid_lines_lock;

-- Only the triggers need it.
REVOKE EXECUTE ON FUNCTION public.bid_is_locked(uuid) FROM PUBLIC, anon, authenticated;
