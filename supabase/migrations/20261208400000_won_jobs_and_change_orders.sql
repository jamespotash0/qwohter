-- Winning a quote proposal makes its project, whoever or whatever won it, and a change order revises a won one (design §20).
-- Legacy proposals are untouched. Safe to run twice.

-- What a version charges and costs for the won variation, in cents; with none recorded, its dearest, as the lists do.
CREATE OR REPLACE FUNCTION public.version_money(p_version uuid, p_variation uuid, OUT sell bigint, OUT cost bigint)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT (v->>'sellCents')::bigint, (v->>'costCents')::bigint
    FROM public.proposal_versions pv, jsonb_array_elements(pv.totals->'variations') v
   WHERE pv.id = p_version AND (p_variation IS NULL OR v->>'variationId' = p_variation::text)
   ORDER BY 1 DESC LIMIT 1;
$$;

-- Apply leaves the dearest variation's price in total_value; a won job is worth the variation that won.
CREATE OR REPLACE FUNCTION public.quote_won_value() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE live uuid[];
BEGIN
  IF NEW.won_variation_id IS NULL THEN
    SELECT array_agg(id) INTO live FROM public.proposal_variations WHERE proposal_id = NEW.id AND status <> 'archived';
    IF cardinality(live) = 1 THEN NEW.won_variation_id := live[1]; END IF;
  END IF;
  NEW.total_value := coalesce((SELECT sell / 100.0 FROM public.version_money(NEW.current_version_id, NEW.won_variation_id)), NEW.total_value);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS quote_won_value ON public.proposals;
CREATE TRIGGER quote_won_value BEFORE UPDATE OF status ON public.proposals FOR EACH ROW
  WHEN (NEW.flow = 'quote' AND NEW.status = 'Won' AND OLD.status IS DISTINCT FROM 'Won') EXECUTE FUNCTION public.quote_won_value();

CREATE OR REPLACE FUNCTION public.quote_won_project() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE col text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.projects WHERE proposal_id = NEW.id) THEN RETURN NULL; END IF;
  SELECT name INTO col FROM public.project_workflow_columns WHERE organization_id = NEW.organization_id ORDER BY column_order LIMIT 1;
  col := coalesce(col, 'To Do');
  INSERT INTO public.projects (proposal_id, organization_id, workflow_status, board_order, priority)
  VALUES (NEW.id, NEW.organization_id, col,
    (SELECT coalesce(max(board_order), 0) + 1 FROM public.projects WHERE organization_id = NEW.organization_id AND workflow_status = col), NULL);
  UPDATE public.proposals SET is_on_board = true WHERE id = NEW.id;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- The board must never undo a customer's signature. The proposals list can still add the project.
  RAISE WARNING 'project not created for proposal %: %', NEW.id, SQLERRM;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS quote_won_project ON public.proposals;
CREATE TRIGGER quote_won_project AFTER UPDATE OF status ON public.proposals FOR EACH ROW
  WHEN (NEW.flow = 'quote' AND NEW.status = 'Won' AND OLD.status IS DISTINCT FROM 'Won') EXECUTE FUNCTION public.quote_won_project();

-- A won proposal stays Won, change order or not: leaving Won deletes its project, with the shipments and payments on it.
CREATE OR REPLACE FUNCTION public.proposal_status_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.flow IS DISTINCT FROM OLD.flow THEN
    RAISE EXCEPTION 'A proposal''s flow cannot change.' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.flow = 'quote' AND OLD.status IN ('Won', 'Paid', 'Rejected') AND NEW.status IS DISTINCT FROM OLD.status
     AND NOT (OLD.status = 'Won' AND NEW.status = 'Paid') THEN
    RAISE EXCEPTION 'This proposal is locked (won/rejected).' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- Opens a won proposal for revision, starting from the version that is in force.
-- Runs as the caller, so row security decides whose proposal it can be.
CREATE OR REPLACE FUNCTION public.start_change_order(p_proposal uuid, p_title text, p_requested_by text DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE prop public.proposals; snap jsonb; co uuid;
BEGIN
  -- Without this lock two people starting at once both get one.
  SELECT * INTO prop FROM public.proposals WHERE id = p_proposal FOR UPDATE;
  IF prop.id IS NULL OR prop.flow IS DISTINCT FROM 'quote' THEN RAISE EXCEPTION 'Proposal not found.'; END IF;
  IF prop.status <> 'Won' THEN RAISE EXCEPTION 'Only a won proposal can have a change order.'; END IF;
  IF prop.current_version_id IS NULL THEN RAISE EXCEPTION 'This proposal was never priced here, so there is nothing to revise.'; END IF;
  IF EXISTS (SELECT 1 FROM public.change_orders WHERE proposal_id = prop.id AND status IN ('open', 'sent')) THEN
    RAISE EXCEPTION 'A change order is already open on this proposal.';
  END IF;

  INSERT INTO public.change_orders (organization_id, proposal_id, project_id, from_version_id, title, requested_by_name, created_by, change_order_number)
  VALUES (prop.organization_id, prop.id, (SELECT id FROM public.projects WHERE proposal_id = prop.id LIMIT 1), prop.current_version_id, btrim(p_title),
    nullif(btrim(p_requested_by), ''), auth.uid(), prop.proposal_number || ' CO-' || (SELECT count(*) + 1 FROM public.change_orders WHERE proposal_id = prop.id))
  RETURNING id INTO co;

  -- The live lines can differ from what was won: the customer signed an older link, or an earlier change was discarded.
  SELECT snapshot INTO snap FROM public.proposal_versions WHERE id = prop.current_version_id;
  UPDATE public.proposal_lines SET removed_at = now()
   WHERE proposal_id = prop.id AND removed_at IS NULL AND id NOT IN (SELECT (l->>'id')::uuid FROM jsonb_array_elements(snap->'lines') l);
  UPDATE public.proposal_lines t
     SET removed_at = NULL, variation_id = (l->>'variationId')::uuid, manufacturer = l->>'manufacturer', part_number = l->>'partNumber',
         description = l->>'description', options = ARRAY(SELECT jsonb_array_elements_text(l->'options')), tag = l->>'tag',
         product_type = l->>'productType', spec_section = l->>'specSection', quantity = (l->>'quantity')::numeric, unit = l->>'unit',
         net_unit_cents = (l->>'netUnitCents')::bigint, net_ext_cents = (l->>'netExtCents')::bigint, category = l->>'category', status = l->>'status'
    FROM jsonb_array_elements(snap->'lines') l WHERE t.proposal_id = prop.id AND t.id = (l->>'id')::uuid;
  UPDATE public.proposal_variations SET status = 'archived'
   WHERE proposal_id = prop.id AND status <> 'archived' AND id NOT IN (SELECT (v->>'id')::uuid FROM jsonb_array_elements(snap->'variations') v);
  -- Renamed or archived since, too; the one that won is always there to revise.
  UPDATE public.proposal_variations t SET name = v->>'name', sort = (v->>'sort')::int, status = CASE WHEN t.id = prop.won_variation_id THEN 'active' ELSE t.status END
    FROM jsonb_array_elements(snap->'variations') v WHERE t.proposal_id = prop.id AND t.id = (v->>'id')::uuid;
  RETURN co;
END $$;

-- Approved: the revision becomes the contract price. Discarded: the version it started from is back in force. Both lock it again.
CREATE OR REPLACE FUNCTION public.finish_change_order(p_id uuid, p_approved boolean, p_version uuid) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE co public.change_orders; prop public.proposals; was record; now_ record;
BEGIN
  SELECT * INTO prop FROM public.proposals WHERE id = (SELECT proposal_id FROM public.change_orders WHERE id = p_id) FOR UPDATE;
  SELECT * INTO co FROM public.change_orders WHERE id = p_id AND proposal_id = prop.id FOR UPDATE;
  IF co.id IS NULL OR co.from_version_id IS NULL THEN RAISE EXCEPTION 'Change order not found.'; END IF;
  IF co.status <> 'open' THEN RAISE EXCEPTION 'This change order was already closed.'; END IF;
  IF p_approved THEN
    -- The price on the dealer's screen, not one a teammate applied a moment ago.
    IF p_version IS DISTINCT FROM prop.current_version_id THEN RAISE EXCEPTION 'The price changed since you opened this. Look it over and try again.'; END IF;
    IF prop.current_version_id = co.from_version_id THEN RAISE EXCEPTION 'Apply the new price in the chat first.'; END IF;
    SELECT * INTO was FROM public.version_money(co.from_version_id, prop.won_variation_id);
    SELECT * INTO now_ FROM public.version_money(prop.current_version_id, prop.won_variation_id);
    IF now_.sell IS NULL THEN RAISE EXCEPTION 'The variation that was won has no price in this version.'; END IF;
    UPDATE public.proposals SET total_value = now_.sell / 100.0, updated_at = now() WHERE id = prop.id;
    UPDATE public.change_orders SET status = 'signed', responded_at = current_date, to_version_id = prop.current_version_id,
           sell_delta_cents = now_.sell - was.sell, cost_delta_cents = now_.cost - was.cost,
           sell_delta = (now_.sell - was.sell) / 100.0, cost_delta = (now_.cost - was.cost) / 100.0 WHERE id = co.id;
  ELSE
    UPDATE public.proposals SET current_version_id = co.from_version_id, updated_at = now() WHERE id = prop.id;
    UPDATE public.change_orders SET status = 'declined', responded_at = current_date, to_version_id = nullif(prop.current_version_id, co.from_version_id) WHERE id = co.id;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.start_change_order(uuid, text, text), public.finish_change_order(uuid, boolean, uuid), public.version_money(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_change_order(uuid, text, text), public.finish_change_order(uuid, boolean, uuid), public.version_money(uuid, uuid) TO authenticated, service_role;

-- Jobs won before this get the value of what was won. Their missing projects aren't made here: some were taken off the board on purpose.
UPDATE public.proposals p SET total_value = m.sell / 100.0
  FROM public.proposals q CROSS JOIN LATERAL public.version_money(q.current_version_id, q.won_variation_id) m
 WHERE q.id = p.id AND p.flow = 'quote' AND p.status = 'Won' AND p.won_variation_id IS NOT NULL AND m.sell IS NOT NULL
   AND p.total_value IS DISTINCT FROM m.sell / 100.0
   AND NOT EXISTS (SELECT 1 FROM public.change_orders c WHERE c.proposal_id = p.id);
