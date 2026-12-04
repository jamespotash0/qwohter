-- Proposal quoting guards and customer matching, run as an authenticated member inside a rolled-back transaction.
-- Local only: psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/scripts/verify_proposal_quoting.sql
BEGIN;

CREATE TEMP TABLE t_ids (k text PRIMARY KEY, v uuid);
GRANT ALL ON t_ids TO authenticated;
INSERT INTO t_ids VALUES ('user', gen_random_uuid()), ('org', gen_random_uuid()), ('other_org', gen_random_uuid());

INSERT INTO auth.users (id, email, aud, role) SELECT v, 'guard-test@example.test', 'authenticated', 'authenticated' FROM t_ids WHERE k = 'user';
INSERT INTO public.profiles (id, email) SELECT v, 'guard-test@example.test' FROM t_ids WHERE k = 'user';
INSERT INTO public.organizations (id, name) SELECT v, 'Guard Test ' || k FROM t_ids WHERE k IN ('org', 'other_org');
INSERT INTO public.memberships (user_id, organization_id, role, status)
SELECT (SELECT v FROM t_ids WHERE k = 'user'), v, 'Member', 'Active' FROM t_ids WHERE k = 'org';
-- A contact in another org, for the same-org check.
INSERT INTO public.contacts (organization_id, full_name, emails) SELECT v, 'Elsewhere', ARRAY['x@else.test'] FROM t_ids WHERE k = 'other_org';
INSERT INTO t_ids SELECT 'elsewhere', id FROM public.contacts WHERE full_name = 'Elsewhere' AND organization_id = (SELECT v FROM t_ids WHERE k = 'other_org');

SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT v FROM t_ids WHERE k = 'user'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

CREATE TEMP TABLE t_out (k text PRIMARY KEY, v uuid);

DO $$
DECLARE
  u uuid := (SELECT v FROM t_ids WHERE k = 'user');
  o uuid := (SELECT v FROM t_ids WHERE k = 'org');
  q uuid; legacy uuid; var uuid; line uuid; c1 uuid; co1 uuid; c2 uuid; co2 uuid; c3 uuid; co3 uuid;
  r record; failed boolean;
BEGIN
  -- Customer matching: creates, then finds by email (any case), then by name; company by name.
  SELECT * INTO r FROM public.find_or_create_customer(o, 'Pat Rivera', 'Pat@Acme.test', 'Acme Builders');
  c1 := r.contact_id; co1 := r.company_id;
  ASSERT c1 IS NOT NULL AND co1 IS NOT NULL, 'customer created';
  ASSERT (SELECT company_id FROM public.contacts WHERE id = c1) = co1, 'new contact linked to its company';
  SELECT * INTO r FROM public.find_or_create_customer(o, 'Someone Else', ' pat@acme.TEST ', ' acme builders ');
  ASSERT r.contact_id = c1 AND r.company_id = co1, 'email wins over name; company matched case-insensitively';
  SELECT * INTO r FROM public.find_or_create_customer(o, 'pat rivera', NULL, NULL);
  ASSERT r.contact_id = c1 AND r.company_id IS NULL, 'name-only match';
  SELECT * INTO r FROM public.find_or_create_customer(o, 'Nobody New', NULL, NULL);
  ASSERT r.contact_id IS NULL, 'a name alone never creates a contact (emails is required)';
  ASSERT (SELECT count(*) FROM public.companies WHERE organization_id = o) = 1, 'one company';
  BEGIN
    PERFORM public.find_or_create_customer((SELECT v FROM t_ids WHERE k = 'other_org'), 'X', 'x@y.test', NULL);
    RAISE EXCEPTION 'other org allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'other org allowed' THEN RAISE; END IF;
  END;

  -- A quoting-flow proposal: display copies come from the CRM rows.
  INSERT INTO public.proposals (organization_id, proposal_number, project_name, proposal_source, created_by, status, contact_id, company_id)
  VALUES (o, 'GT-' || left(o::text, 8), 'Atrium', 'quote', u, 'Draft', c1, co1) RETURNING id INTO q;
  ASSERT (SELECT client_name = 'Pat Rivera' AND client_company = 'Acme Builders' FROM public.proposals WHERE id = q), 'display copies';
  BEGIN
    UPDATE public.proposals SET contact_id = (SELECT v FROM t_ids WHERE k = 'elsewhere') WHERE id = q;
    RAISE EXCEPTION 'cross-org contact allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'cross-org contact allowed' THEN RAISE; END IF;
  END;

  INSERT INTO public.proposal_variations (organization_id, proposal_id, name) VALUES (o, q, 'Fabric') RETURNING id INTO var;
  INSERT INTO public.proposal_lines (organization_id, proposal_id, variation_id, description) VALUES (o, q, var, 'Panel') RETURNING id INTO line;

  -- Won locks it.
  UPDATE public.proposals SET status = 'Won' WHERE id = q;
  failed := false;
  BEGIN UPDATE public.proposal_lines SET quantity = 2 WHERE id = line; EXCEPTION WHEN check_violation THEN failed := true; END;
  ASSERT failed, 'edit on Won refused';

  -- Another, unlocked proposal: a row can't move into or out of a locked one.
  INSERT INTO public.proposals (organization_id, proposal_number, project_name, proposal_source, created_by, status)
  VALUES (o, 'GT2-' || left(o::text, 8), 'Lobby', 'quote', u, 'Draft') RETURNING id INTO legacy;
  failed := false;
  BEGIN UPDATE public.proposal_lines SET proposal_id = legacy WHERE id = line; EXCEPTION WHEN check_violation OR raise_exception THEN failed := true; END;
  ASSERT failed, 'move out of a locked proposal refused';
  INSERT INTO public.proposal_variations (organization_id, proposal_id, name) VALUES (o, legacy, 'Glass') RETURNING id INTO var;
  failed := false;
  BEGIN UPDATE public.proposal_variations SET proposal_id = q WHERE id = var; EXCEPTION WHEN check_violation OR raise_exception THEN failed := true; END;
  ASSERT failed, 'move into another proposal refused';

  -- Change orders only on Won; an open one unlocks.
  failed := false;
  BEGIN INSERT INTO public.change_orders (organization_id, proposal_id, title) VALUES (o, legacy, 'CO on draft');
  EXCEPTION WHEN check_violation THEN failed := true; END;
  ASSERT failed, 'change order on Draft refused';
  INSERT INTO public.change_orders (organization_id, proposal_id, title) VALUES (o, q, 'Add a panel');
  UPDATE public.proposal_lines SET quantity = 2 WHERE id = line;
  ASSERT (SELECT quantity FROM public.proposal_lines WHERE id = line) = 2, 'open change order unlocks';
  UPDATE public.change_orders SET status = 'sent' WHERE proposal_id = q;

  UPDATE public.proposals SET status = 'Rejected' WHERE id = legacy;
  failed := false;
  BEGIN INSERT INTO public.change_orders (organization_id, proposal_id, title) VALUES (o, legacy, 'CO on rejected');
  EXCEPTION WHEN check_violation THEN failed := true; END;
  ASSERT failed, 'change order on Rejected refused';
  failed := false;
  BEGIN INSERT INTO public.proposal_lines (organization_id, proposal_id, description) VALUES (o, legacy, 'x');
  EXCEPTION WHEN check_violation THEN failed := true; END;
  ASSERT failed, 'insert on Rejected refused';

  -- The legacy wizard path: a member moves a legacy proposal Draft -> Submitted -> Won.
  INSERT INTO public.proposals (organization_id, proposal_number, project_name, created_by, status, client_name)
  VALUES (o, 'GTL-' || left(o::text, 8), 'Legacy', u, 'Draft', 'Typed Name') RETURNING id INTO legacy;
  UPDATE public.proposals SET status = 'Submitted' WHERE id = legacy;
  UPDATE public.proposals SET status = 'Won', project_name = 'Legacy won' WHERE id = legacy;
  ASSERT (SELECT status = 'Won' AND won_at IS NOT NULL AND submitted_at IS NOT NULL AND client_name = 'Typed Name'
          FROM public.proposals WHERE id = legacy), 'legacy status flow';
  ASSERT (SELECT count(*) FROM public.proposal_status_transitions WHERE proposal_id = legacy) = 3, 'transitions logged';
  RAISE NOTICE 'proposal quoting guards: all passed';
END $$;

ROLLBACK;
