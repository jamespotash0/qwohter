-- Winning makes the project, and change orders revise a won proposal. Run as a real member inside a rolled-back transaction.
-- Local only: psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/scripts/verify_change_orders.sql
BEGIN;
DO $$
DECLARE
  u uuid := gen_random_uuid(); stranger uuid := gen_random_uuid(); o uuid; o2 uuid; p uuid; a uuid; b uuid; l1 uuid; l2 uuid; v1 uuid; v2 uuid; v3 uuid; co uuid; r record; msg text;
  snap jsonb; tot text := '{"variations":[{"variationId":"%s","sellCents":%s,"costCents":%s},{"variationId":"%s","sellCents":900000,"costCents":700000}]}';
BEGIN
  INSERT INTO auth.users (id, email, aud, role) VALUES (u, 'co@example.test', 'authenticated', 'authenticated'), (stranger, 'co2@example.test', 'authenticated', 'authenticated');
  INSERT INTO public.profiles (id, email) VALUES (u, 'co@example.test'), (stranger, 'co2@example.test');
  INSERT INTO public.organizations (name) VALUES ('CO Test') RETURNING id INTO o;
  INSERT INTO public.organizations (name) VALUES ('Other') RETURNING id INTO o2;
  INSERT INTO public.memberships (user_id, organization_id, role, status) VALUES (u, o, 'Member', 'Active'), (stranger, o2, 'Owner', 'Active');
  INSERT INTO public.proposals (organization_id, proposal_number, project_name, flow, created_by, status) VALUES (o, 'CO-1001', 'Job', 'quote', u, 'Draft') RETURNING id INTO p;
  INSERT INTO public.proposal_variations (organization_id, proposal_id, name, sort) VALUES (o, p, 'Fabric', 0) RETURNING id INTO a;
  INSERT INTO public.proposal_variations (organization_id, proposal_id, name, sort) VALUES (o, p, 'Glass', 1) RETURNING id INTO b;
  INSERT INTO public.proposal_lines (organization_id, proposal_id, variation_id, description, quantity, net_unit_cents, net_ext_cents, category) VALUES (o, p, a, 'Wall', 1, 100, 100, 'product') RETURNING id INTO l1;
  snap := jsonb_build_object('variations', jsonb_build_array(jsonb_build_object('id', a, 'name', 'Fabric', 'sort', 0), jsonb_build_object('id', b, 'name', 'Glass', 'sort', 1)),
    'lines', jsonb_build_array(jsonb_build_object('id', l1, 'variationId', a, 'description', 'Wall', 'options', '[]'::jsonb, 'quantity', 1, 'netUnitCents', 100, 'netExtCents', 100, 'category', 'product', 'status', 'ok')));
  INSERT INTO public.proposal_versions (organization_id, proposal_id, number, snapshot, ops, totals) VALUES (o, p, 1, snap, '[]', format(tot, a, 500000, 400000, b)::jsonb) RETURNING id INTO v1;
  UPDATE public.proposals SET current_version_id = v1, total_value = 9000 WHERE id = p;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);

  -- Winning: the won variation's price, and one project in the first column.
  UPDATE public.proposals SET status = 'Won', won_variation_id = a WHERE id = p;
  SELECT * INTO r FROM public.proposals WHERE id = p;
  ASSERT r.total_value = 5000 AND r.is_on_board, 'worth the variation that won, and on the board';
  ASSERT (SELECT count(*) FROM public.projects WHERE proposal_id = p) = 1, 'one project';

  -- Another company can't touch it.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.start_change_order(p, 'Theirs'); msg := ''; EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  ASSERT msg = 'Proposal not found.', 'stranger starts: ' || msg;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);

  PERFORM set_config('role', 'postgres', true);
  ALTER TABLE public.proposal_variations DISABLE TRIGGER proposal_variations_lock;
  UPDATE public.proposal_variations SET name = 'Renamed', status = 'archived' WHERE id = a;
  ALTER TABLE public.proposal_variations ENABLE TRIGGER proposal_variations_lock;
  PERFORM set_config('role', 'authenticated', true);

  -- Locked until a change order opens; only one at a time; and it still can't leave Won.
  BEGIN UPDATE public.proposal_lines SET quantity = 2 WHERE id = l1; msg := ''; EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  ASSERT msg LIKE '%locked%', 'locked: ' || msg;
  co := public.start_change_order(p, ' Add a pass door ', 'Dana');
  SELECT * INTO r FROM public.change_orders WHERE id = co;
  ASSERT r.status = 'open' AND r.title = 'Add a pass door' AND r.from_version_id = v1 AND r.change_order_number = 'CO-1001 CO-1' AND r.project_id IS NOT NULL AND r.created_by = u, 'logged on the job';
  ASSERT EXISTS (SELECT 1 FROM public.proposal_variations WHERE id = a AND name = 'Fabric' AND status = 'active'), 'the won variation is back as it was won';
  BEGIN PERFORM public.start_change_order(p, 'Again'); msg := ''; EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  ASSERT msg LIKE '%already open%', 'second one: ' || msg;
  BEGIN UPDATE public.proposals SET status = 'Draft' WHERE id = p; msg := ''; EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  ASSERT msg LIKE '%locked%' AND (SELECT count(*) FROM public.projects WHERE proposal_id = p) = 1, 'stays Won, keeps its project: ' || msg;

  -- Revised: the contract price waits for the approval.
  UPDATE public.proposal_lines SET quantity = 2 WHERE id = l1;
  INSERT INTO public.proposal_lines (organization_id, proposal_id, variation_id, description, quantity, category) VALUES (o, p, a, 'Pass door', 1, 'product') RETURNING id INTO l2;
  BEGIN PERFORM public.finish_change_order(co, true, v1); msg := ''; EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  ASSERT msg LIKE 'Apply the new price%', 'nothing applied: ' || msg;
  PERFORM set_config('role', 'postgres', true);
  INSERT INTO public.proposal_versions (organization_id, proposal_id, number, snapshot, ops, totals) VALUES (o, p, 2, snap, '[]', format(tot, a, 560000, 430000, b)::jsonb) RETURNING id INTO v2;
  UPDATE public.proposals SET current_version_id = v2 WHERE id = p;
  PERFORM set_config('role', 'authenticated', true);
  ASSERT (SELECT total_value FROM public.proposals WHERE id = p) = 5000, 'contract price unchanged while open';

  -- Discarded: back to what was won, and the next one starts from it, not from the discarded edits.
  PERFORM public.finish_change_order(co, false, NULL);
  SELECT * INTO r FROM public.proposals WHERE id = p;
  ASSERT r.current_version_id = v1 AND r.total_value = 5000 AND r.status = 'Won', 'discarded';
  BEGIN PERFORM public.finish_change_order(co, true, v1); msg := ''; EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  ASSERT msg LIKE '%already closed%', 'closed twice: ' || msg;
  co := public.start_change_order(p, 'Second try');
  ASSERT (SELECT quantity FROM public.proposal_lines WHERE id = l1) = 1 AND (SELECT removed_at IS NOT NULL FROM public.proposal_lines WHERE id = l2), 'starts from the won lines';

  -- Approved: the new contract price, and locked again.
  PERFORM set_config('role', 'postgres', true);
  INSERT INTO public.proposal_versions (organization_id, proposal_id, number, snapshot, ops, totals) VALUES (o, p, 3, snap, '[]', format(tot, a, 560050, 430000, b)::jsonb) RETURNING id INTO v3;
  UPDATE public.proposals SET current_version_id = v3 WHERE id = p;
  PERFORM set_config('role', 'authenticated', true);
  BEGIN PERFORM public.finish_change_order(co, true, v2); msg := ''; EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  ASSERT msg LIKE 'The price changed%', 'stale screen: ' || msg;
  PERFORM public.finish_change_order(co, true, v3);
  ASSERT (SELECT total_value FROM public.proposals WHERE id = p) = 5600.50, 'new contract price';
  SELECT * INTO r FROM public.change_orders WHERE id = co;
  ASSERT r.status = 'signed' AND r.to_version_id = v3 AND r.sell_delta_cents = 60050 AND r.cost_delta_cents = 30000 AND r.sell_delta = 600.50 AND r.responded_at IS NOT NULL, 'what it changed';
  BEGIN UPDATE public.proposal_lines SET quantity = 9 WHERE id = l1; msg := ''; EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  ASSERT msg LIKE '%locked%', 'locked again: ' || msg;
  PERFORM set_config('role', 'postgres', true);
  ASSERT NOT has_function_privilege('anon', 'public.start_change_order(uuid,text,text)', 'EXECUTE') AND NOT has_function_privilege('anon', 'public.finish_change_order(uuid,boolean,uuid)', 'EXECUTE'), 'signed in only';
  RAISE NOTICE 'change orders: all passed';
END $$;
ROLLBACK;
