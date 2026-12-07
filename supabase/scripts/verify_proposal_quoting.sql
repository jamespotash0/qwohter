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
  -- Email not found: a same-name contact with another email is someone else; one with no email gets this one.
  SELECT * INTO r FROM public.find_or_create_customer(o, 'Pat Rivera', 'pat.other@acme.test', NULL);
  ASSERT r.contact_id <> c1 AND r.matches = 0, 'same name, different email: new contact';
  INSERT INTO public.contacts (organization_id, full_name, emails) VALUES (o, 'Sam Noemail', '{}') RETURNING id INTO c3;
  SELECT * INTO r FROM public.find_or_create_customer(o, 'sam noemail', 'Sam@Site.test', NULL);
  ASSERT r.contact_id = c3 AND r.matches = 1, 'same name, no email: linked';
  ASSERT (SELECT emails = ARRAY['sam@site.test'] FROM public.contacts WHERE id = c3), 'email added to it';
  SELECT * INTO r FROM public.find_or_create_customer(o, 'pat rivera', NULL, 'Acme Builders');
  ASSERT r.contact_id = c1, 'name-only match within the company';
  ASSERT (SELECT count(*) FROM public.companies WHERE organization_id = o) = 1, 'one company';

  -- Name only: 0 matches creates (no email), 1 links, 2+ creates a new one and says so.
  SELECT * INTO r FROM public.find_or_create_customer(o, 'Lee Park', NULL, NULL);
  c2 := r.contact_id;
  ASSERT c2 IS NOT NULL AND NOT r.ambiguous AND r.matches = 0, 'name-only, no match: created';
  ASSERT (SELECT emails = '{}' FROM public.contacts WHERE id = c2), 'name-only contact has no email';
  SELECT * INTO r FROM public.find_or_create_customer(o, ' lee park ', NULL, NULL);
  ASSERT r.contact_id = c2 AND NOT r.ambiguous AND r.matches = 1, 'name-only, one match: linked';
  INSERT INTO public.contacts (organization_id, full_name, emails) VALUES (o, 'Lee Park', '{}');
  SELECT * INTO r FROM public.find_or_create_customer(o, 'Lee Park', NULL, NULL);
  ASSERT r.ambiguous AND r.matches = 2 AND r.contact_id <> c2, 'two matches: new contact, flagged';
  ASSERT (SELECT count(*) FROM public.contacts WHERE organization_id = o AND full_name = 'Lee Park') = 3, 'third Lee Park made';
  -- Same name in another org is not a match (and not visible).
  SELECT * INTO r FROM public.find_or_create_customer(o, 'Elsewhere', NULL, NULL);
  ASSERT r.matches = 0 AND r.contact_id <> (SELECT v FROM t_ids WHERE k = 'elsewhere'), 'other org name not matched';
  -- With a company, the name must match within that company.
  SELECT * INTO r FROM public.find_or_create_customer(o, 'Pat Rivera', NULL, 'Acme Builders');
  ASSERT r.contact_id = c1 AND r.matches = 1, 'name + company: linked';
  SELECT * INTO r FROM public.find_or_create_customer(o, 'Pat Rivera', NULL, 'Other Co');
  ASSERT r.contact_id <> c1 AND r.matches = 0, 'name in another company: created';
  BEGIN
    PERFORM public.find_or_create_customer((SELECT v FROM t_ids WHERE k = 'other_org'), 'X', 'x@y.test', NULL);
    RAISE EXCEPTION 'other org allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'other org allowed' THEN RAISE; END IF;
  END;

  -- A quoting-flow proposal: display copies come from the CRM rows.
  INSERT INTO public.proposals (organization_id, proposal_number, project_name, flow, created_by, status, contact_id, company_id)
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
  INSERT INTO public.proposals (organization_id, proposal_number, project_name, flow, created_by, status)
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

  -- Status: a locked quote proposal can't go back to Draft or switch flow; Won -> Paid stays locked.
  failed := false;
  BEGIN UPDATE public.proposals SET status = 'Draft' WHERE id = q; EXCEPTION WHEN check_violation THEN failed := true; END;
  ASSERT failed, 'Won -> Draft refused without an open change order';
  failed := false;
  BEGIN UPDATE public.proposals SET flow = 'legacy' WHERE id = q; EXCEPTION WHEN check_violation THEN failed := true; END;
  ASSERT failed, 'flow switch refused';
  UPDATE public.proposals SET status = 'Paid' WHERE id = q;
  failed := false;
  BEGIN UPDATE public.proposal_lines SET quantity = 3 WHERE id = line; EXCEPTION WHEN check_violation THEN failed := true; END;
  ASSERT failed, 'Paid is locked';
  failed := false;
  BEGIN UPDATE public.proposals SET status = 'Won' WHERE id = q; EXCEPTION WHEN check_violation THEN failed := true; END;
  ASSERT failed, 'Paid -> Won refused';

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
  UPDATE public.proposals SET status = 'Draft' WHERE id = legacy;
  ASSERT (SELECT status FROM public.proposals WHERE id = legacy) = 'Draft', 'legacy Won -> Draft still allowed';
  failed := false;
  BEGIN UPDATE public.proposals SET flow = 'quote' WHERE id = legacy; EXCEPTION WHEN check_violation THEN failed := true; END;
  ASSERT failed, 'member legacy -> quote flow switch refused';
END $$;

RESET ROLE;

-- Deletes that null a reference on a locked proposal's rows go through: a user who made a version,
-- and an attachment behind a quote file.
DO $$
DECLARE
  u uuid := (SELECT v FROM t_ids WHERE k = 'user');
  o uuid := (SELECT v FROM t_ids WHERE k = 'org');
  u2 uuid := gen_random_uuid();
  p uuid; ver uuid; att uuid; f uuid; failed boolean;
BEGIN
  INSERT INTO auth.users (id, email, aud, role) VALUES (u2, 'guard-test-2@example.test', 'authenticated', 'authenticated');
  INSERT INTO public.profiles (id, email) VALUES (u2, 'guard-test-2@example.test');
  INSERT INTO public.proposals (organization_id, proposal_number, project_name, flow, created_by, status)
  VALUES (o, 'GT3-' || left(o::text, 8), 'Deletes', 'quote', u, 'Draft') RETURNING id INTO p;
  INSERT INTO public.proposal_versions (organization_id, proposal_id, number, snapshot, created_by)
  VALUES (o, p, 1, '{}', u2) RETURNING id INTO ver;
  INSERT INTO public.attachments (organization_id, entity_type, entity_id, file_name, file_path, file_size, file_type)
  VALUES (o, 'proposal', p, 'q.pdf', o::text || '/q.pdf', 1, 'application/pdf') RETURNING id INTO att;
  INSERT INTO public.proposal_files (organization_id, proposal_id, attachment_id, sha256)
  VALUES (o, p, att, 'abc') RETURNING id INTO f;
  UPDATE public.proposals SET status = 'Won' WHERE id = p;

  -- A direct UPDATE that nulls a reference is still an edit on a locked proposal.
  failed := false;
  BEGIN UPDATE public.proposal_versions SET created_by = NULL WHERE id = ver; EXCEPTION WHEN check_violation THEN failed := true; END;
  ASSERT failed, 'direct created_by = NULL refused';
  failed := false;
  BEGIN UPDATE public.proposal_files SET attachment_id = NULL WHERE id = f; EXCEPTION WHEN check_violation THEN failed := true; END;
  ASSERT failed, 'direct attachment_id = NULL refused';
  INSERT INTO t_out VALUES ('ver', ver), ('file', f), ('u2', u2), ('att', att);
END $$;

-- The same attempts as a member change nothing (RLS has no UPDATE path, and the lock refuses one anyway).
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN UPDATE public.proposal_versions SET created_by = NULL WHERE id = (SELECT v FROM t_out WHERE k = 'ver'); EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN UPDATE public.proposal_files SET attachment_id = NULL WHERE id = (SELECT v FROM t_out WHERE k = 'file'); EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
RESET ROLE;

DO $$
DECLARE
  ver uuid := (SELECT v FROM t_out WHERE k = 'ver');
  f uuid := (SELECT v FROM t_out WHERE k = 'file');
  u2 uuid := (SELECT v FROM t_out WHERE k = 'u2');
  att uuid := (SELECT v FROM t_out WHERE k = 'att');
  failed boolean;
BEGIN
  ASSERT (SELECT created_by = u2 FROM public.proposal_versions WHERE id = ver), 'member could not null created_by';
  ASSERT (SELECT attachment_id = att FROM public.proposal_files WHERE id = f), 'member could not null attachment_id';

  DELETE FROM auth.users WHERE id = u2;
  ASSERT (SELECT created_by IS NULL FROM public.proposal_versions WHERE id = ver), 'deleting a user nulls created_by on a Won proposal';
  DELETE FROM public.attachments WHERE id = att;
  ASSERT (SELECT attachment_id IS NULL FROM public.proposal_files WHERE id = f), 'deleting an attachment nulls the file ref on a Won proposal';
  failed := false;
  BEGIN UPDATE public.proposal_versions SET reason = 'edit' WHERE id = ver; EXCEPTION WHEN check_violation THEN failed := true; END;
  ASSERT failed, 'other edits still refused';
END $$;

-- Chat messages and wording requests name a variation of their own proposal, and let go of it when it's deleted.
DO $$
DECLARE
  o uuid := (SELECT v FROM t_ids WHERE k = 'org');
  p1 uuid; p2 uuid; v1 uuid; v2 uuid; m uuid; a uuid; failed boolean;
BEGIN
  INSERT INTO public.proposals (organization_id, proposal_number, project_name, status, flow) VALUES (o, 'CV-1', 'One', 'Draft', 'quote') RETURNING id INTO p1;
  INSERT INTO public.proposals (organization_id, proposal_number, project_name, status, flow) VALUES (o, 'CV-2', 'Two', 'Draft', 'quote') RETURNING id INTO p2;
  INSERT INTO public.proposal_variations (organization_id, proposal_id, name, sort) VALUES (o, p1, 'A', 0) RETURNING id INTO v1;
  INSERT INTO public.proposal_variations (organization_id, proposal_id, name, sort) VALUES (o, p2, 'B', 0) RETURNING id INTO v2;
  INSERT INTO public.proposal_messages (organization_id, proposal_id, role, content, variation_id) VALUES (o, p1, 'user', 'hi', v1) RETURNING id INTO m;
  INSERT INTO public.ai_prompts (organization_id, surface, prompt, proposal_id, variation_id) VALUES (o, 'document', 'hi', p1, v1) RETURNING id INTO a;
  failed := false;
  BEGIN UPDATE public.proposal_messages SET variation_id = v2 WHERE id = m; EXCEPTION WHEN foreign_key_violation THEN failed := true; END;
  ASSERT failed, 'a message cannot name another proposal''s variation';
  failed := false;
  BEGIN UPDATE public.ai_prompts SET variation_id = v2 WHERE id = a; EXCEPTION WHEN foreign_key_violation THEN failed := true; END;
  ASSERT failed, 'a wording request cannot name another proposal''s variation';
  failed := false;
  BEGIN INSERT INTO public.ai_prompts (organization_id, surface, prompt, variation_id) VALUES (o, 'dashboard', 'hi', v1); EXCEPTION WHEN check_violation THEN failed := true; END;
  ASSERT failed, 'only wording requests name a variation';
  DELETE FROM public.proposals WHERE id = p1;
  ASSERT NOT EXISTS (SELECT 1 FROM public.proposal_messages WHERE id = m), 'deleting a proposal deletes its chat';
  ASSERT (SELECT proposal_id IS NULL AND variation_id IS NULL FROM public.ai_prompts WHERE id = a), 'its wording requests stay in the log, pointing at nothing';
  RAISE NOTICE 'proposal quoting guards: all passed';
END $$;

ROLLBACK;
