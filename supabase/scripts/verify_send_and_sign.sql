-- Sending and signing quote proposals, run as the service role and as a real member inside a rolled-back transaction.
-- Local only: psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/scripts/verify_send_and_sign.sql
BEGIN;

CREATE TEMP TABLE t_ids (k text PRIMARY KEY, v uuid);
GRANT ALL ON t_ids TO authenticated, service_role;
INSERT INTO t_ids VALUES ('user', gen_random_uuid()), ('org', gen_random_uuid()), ('other_org', gen_random_uuid());
CREATE FUNCTION pg_temp.id(key text) RETURNS uuid LANGUAGE sql AS $$ SELECT v FROM pg_temp.t_ids WHERE k = key $$;

INSERT INTO auth.users (id, email, aud, role) VALUES (pg_temp.id('user'), 'send-test@example.test', 'authenticated', 'authenticated');
INSERT INTO public.profiles (id, email) VALUES (pg_temp.id('user'), 'send-test@example.test');
INSERT INTO public.organizations (id, name) SELECT v, 'Send Test ' || k FROM t_ids WHERE k IN ('org', 'other_org');
INSERT INTO public.memberships (user_id, organization_id, role, status) VALUES (pg_temp.id('user'), pg_temp.id('org'), 'Member', 'Active');

-- Who is calling, the way PostgREST sets it up: the service role has no user.
CREATE FUNCTION pg_temp.as_member() RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  PERFORM set_config('role', 'postgres', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('user'), 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
END $$;
CREATE FUNCTION pg_temp.as_service() RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  PERFORM set_config('role', 'service_role', true);
END $$;

-- Runs a statement that must be refused, with an error containing `expected`.
CREATE FUNCTION pg_temp.refused(label text, stmt text, expected text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE hit boolean := false;
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN
    hit := true;
    ASSERT position(expected IN SQLERRM) > 0, format('%s: expected "%s", got "%s"', label, expected, SQLERRM);
  END;
  ASSERT hit, label || ': was allowed';
END $$;

-- A quote proposal with two variations, two versions (v2 current) and one document per version and variation,
-- plus a reworded one for v2. Keys are '<name>', '<name>.a', '<name>.v2', '<name>.v2a', '<name>.v2a+'...
CREATE FUNCTION pg_temp.make_quote(name text, org uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE p uuid; i uuid; n int := 0; ver int; var text;
BEGIN
  INSERT INTO public.proposals (organization_id, proposal_number, project_name, flow, created_by, status)
  VALUES (org, 'SS-' || name, name, 'quote', pg_temp.id('user'), 'Draft') RETURNING id INTO p;
  INSERT INTO t_ids VALUES (name, p);
  FOREACH var IN ARRAY ARRAY['a', 'b'] LOOP
    INSERT INTO public.proposal_variations (organization_id, proposal_id, name) VALUES (org, p, var) RETURNING id INTO i;
    INSERT INTO t_ids VALUES (name || '.' || var, i);
  END LOOP;
  FOR ver IN 1..2 LOOP
    INSERT INTO public.proposal_versions (organization_id, proposal_id, number, snapshot, totals) VALUES (org, p, ver, '{}',
      jsonb_build_object('variations', jsonb_build_array(
        jsonb_build_object('variationId', pg_temp.id(name || '.a'), 'sellCents', 5798571, 'lines', '[]'::jsonb),
        jsonb_build_object('variationId', pg_temp.id(name || '.b'), 'sellCents', 4000005, 'lines', '[]'::jsonb)))) RETURNING id INTO i;
    INSERT INTO t_ids VALUES (name || '.v' || ver, i);
    FOREACH var IN ARRAY ARRAY['a', 'b', 'a+'] LOOP
      n := n + 1;
      INSERT INTO public.proposal_renders (organization_id, proposal_id, version, template_html, view_snapshot, source, variation_id, proposal_version_id)
      VALUES (org, p, n, '<p></p>', '{}', 'draft', pg_temp.id(name || '.' || left(var, 1)), pg_temp.id(name || '.v' || ver)) RETURNING id INTO i;
      INSERT INTO t_ids VALUES (name || '.v' || ver || var, i);
    END LOOP;
  END LOOP;
  UPDATE public.proposals SET current_version_id = pg_temp.id(name || '.v2'), total_value = 57985.71 WHERE id = p;
  RETURN p;
END $$;

CREATE FUNCTION pg_temp.payload(name text, ver text, var text, email text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('proposal_id', pg_temp.id(name), 'variation_id', pg_temp.id(name || '.' || left(var, 1)),
    'version_id', pg_temp.id(name || '.' || ver), 'render_id', pg_temp.id(name || '.' || ver || var), 'total_cents', CASE left(var, 1) WHEN 'a' THEN 5798571 ELSE 4000005 END,
    'client_email', email, 'client_name', 'Jane', 'client_company', 'Hartwell', 'pdf_path', 'x/' || ver || var || '.pdf', 'pdf_hash', 'abc',
    'signature_positions', NULL, 'expires_at', now() + interval '30 days', 'sent_by', pg_temp.id('user')) $$;
CREATE FUNCTION pg_temp.send(name text, ver text, var text, email text, OUT token_id uuid, OUT access_token uuid, OUT is_new boolean)
LANGUAGE sql AS $$ SELECT * FROM public.record_quote_send(pg_temp.payload(name, ver, var, email)) $$;
CREATE FUNCTION pg_temp.sign(token uuid) RETURNS text LANGUAGE sql AS $$
  SELECT public.accept_quote_signature(jsonb_build_object('token_id', token, 'signer_name', 'Jane', 'signer_email', 'jane@hartwell.test',
    'signer_company', 'Hartwell', 'signature_type', 'Type', 'signature_data', 'Jane', 'signature_font', 'Caveat',
    'signed_pdf_path', 'x/signed.pdf', 'ip_address', '203.0.113.9', 'user_agent', 'test')) $$;
CREATE FUNCTION pg_temp.token_status(token uuid) RETURNS text LANGUAGE sql AS $$ SELECT status FROM public.proposal_signing_tokens WHERE id = token $$;

-- A trusted function a member may call: its writes are the function's, not the member's.
CREATE FUNCTION pg_temp.definer_touch(token uuid) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  UPDATE public.proposal_signing_tokens SET unsigned_pdf_hash = 'set by definer' WHERE id = token $$;

SELECT pg_temp.make_quote(n, pg_temp.id('org')) FROM unnest(ARRAY['q', 'rej', 'exp', 'guard', 'old', 'never', 'draft']) n;
SELECT pg_temp.make_quote('foreign', pg_temp.id('other_org'));

DO $$
DECLARE
  a record; b record; c record; d record; again record; r record; s text; p jsonb; legacy uuid; t uuid; stmt text; k text;
BEGIN
  PERFORM pg_temp.as_service();
  ASSERT auth.uid() IS NULL AND current_user = 'service_role', 'running as an edge function would';

  -- Sending ------------------------------------------------------------------------------------------------------
  UPDATE public.proposals SET current_version_id = pg_temp.id('q.v1') WHERE id = pg_temp.id('q');
  SELECT * INTO a FROM pg_temp.send('q', 'v1', 'a', 'jane@hartwell.test');
  ASSERT a.is_new AND a.token_id IS NOT NULL AND a.access_token IS NOT NULL, 'a send returns its link';
  SELECT * INTO r FROM public.proposals WHERE id = pg_temp.id('q');
  ASSERT r.status = 'Submitted' AND r.submitted_at IS NOT NULL, 'Draft -> Submitted';
  SELECT * INTO r FROM public.proposal_signing_tokens WHERE id = a.token_id;
  ASSERT r.organization_id = pg_temp.id('org') AND r.proposal_version_id = pg_temp.id('q.v1') AND r.variation_id = pg_temp.id('q.a')
    AND r.render_id = pg_temp.id('q.v1a') AND r.total_cents = 5798571 AND r.status = 'Pending' AND r.access_token = a.access_token
    AND r.unsigned_pdf_path = 'x/v1a.pdf' AND r.unsigned_pdf_hash = 'abc' AND r.unsigned_pdf_url IS NULL
    AND r.signature_positions IS NULL AND r.expires_at > now() AND r.sent_by = pg_temp.id('user')
    AND r.client_name = 'Jane' AND r.client_company = 'Hartwell', 'the link is pinned to what was sent';
  ASSERT (SELECT count(*) FROM public.proposal_status_transitions WHERE proposal_id = pg_temp.id('q') AND to_status = 'Submitted') = 1, 'transition logged';

  SELECT * INTO again FROM pg_temp.send('q', 'v1', 'a', 'Jane@Hartwell.TEST');
  ASSERT NOT again.is_new AND again.token_id = a.token_id AND again.access_token = a.access_token, 'the same send returns the same link';
  ASSERT (SELECT count(*) FROM public.proposal_signing_tokens WHERE proposal_id = pg_temp.id('q')) = 1, 'one link';

  -- A newer version replaces every link to the older one, and only those.
  UPDATE public.proposals SET current_version_id = pg_temp.id('q.v2') WHERE id = pg_temp.id('q');
  UPDATE public.proposal_signing_tokens SET status = 'Viewed' WHERE id = a.token_id;
  SELECT * INTO b FROM pg_temp.send('q', 'v2', 'b', 'jane@hartwell.test');
  ASSERT b.is_new AND pg_temp.token_status(a.token_id) = 'Revoked', 'older version''s link replaced';
  SELECT * INTO c FROM pg_temp.send('q', 'v2', 'a', 'other@customer.test');
  SELECT * INTO d FROM pg_temp.send('q', 'v2', 'a', 'jane@hartwell.test');
  ASSERT pg_temp.token_status(b.token_id) = 'Pending', 'another variation on the same version keeps its link';
  ASSERT pg_temp.token_status(c.token_id) = 'Pending', 'another customer on the same version keeps their link';

  -- Reworded: same version, variation and customer, new document.
  SELECT * INTO again FROM pg_temp.send('q', 'v2', 'a+', 'JANE@hartwell.test');
  ASSERT again.is_new AND pg_temp.token_status(d.token_id) = 'Revoked', 'a reworded document replaces that customer''s link';
  ASSERT pg_temp.token_status(b.token_id) = 'Pending' AND pg_temp.token_status(c.token_id) = 'Pending', 'and nobody else''s';
  d := again;

  -- An expired link isn't handed out again.
  UPDATE public.proposal_signing_tokens SET expires_at = now() - interval '1 day' WHERE id = d.token_id;
  SELECT * INTO again FROM pg_temp.send('q', 'v2', 'a+', 'jane@hartwell.test');
  ASSERT again.is_new AND pg_temp.token_status(d.token_id) = 'Revoked', 'an expired link is replaced';
  d := again;

  -- "The same send" is the same variation too, even for a link wrongly recorded against another one's document.
  INSERT INTO public.proposal_signing_tokens (organization_id, proposal_id, client_email, total_cents, variation_id, proposal_version_id, render_id)
  VALUES (pg_temp.id('org'), pg_temp.id('q'), 'third@customer.test', 1, pg_temp.id('q.b'), pg_temp.id('q.v2'), pg_temp.id('q.v2a')) RETURNING id INTO t;
  SELECT * INTO again FROM pg_temp.send('q', 'v2', 'a', 'third@customer.test');
  ASSERT again.is_new AND again.token_id <> t, 'another variation''s link is not the same send';

  -- The document and the total must be that version and variation's own.
  p := pg_temp.payload('q', 'v2', 'a', 'x@y.test');
  FOREACH k IN ARRAY ARRAY['q.v2b', 'q.v1a', 'guard.v2a'] LOOP
    PERFORM pg_temp.refused('document ' || k, format('SELECT public.record_quote_send(%L)', p || jsonb_build_object('render_id', pg_temp.id(k))), 'document does not match');
  END LOOP;
  FOREACH k IN ARRAY ARRAY['4000005', '5798572', NULL] LOOP
    PERFORM pg_temp.refused('total ' || coalesce(k, 'null'), format('SELECT public.record_quote_send(%L)', p || jsonb_build_object('total_cents', k)), 'total does not match');
  END LOOP;

  PERFORM pg_temp.refused('stale version', format('SELECT public.record_quote_send(%L)', pg_temp.payload('q', 'v1', 'a', 'jane@hartwell.test')), 'stale version');
  UPDATE public.proposals SET current_version_id = NULL WHERE id = pg_temp.id('never');
  PERFORM pg_temp.refused('never priced', format('SELECT public.record_quote_send(%L)',
    jsonb_build_object('proposal_id', pg_temp.id('never'), 'client_email', 'x@y.test')), 'stale version');
  UPDATE public.proposals SET status = 'Rejected' WHERE id = pg_temp.id('never');
  PERFORM pg_temp.refused('send on Rejected', format('SELECT public.record_quote_send(%L)', pg_temp.payload('never', 'v2', 'a', 'x@y.test')), 'This proposal is locked (won/rejected).');
  INSERT INTO public.proposals (organization_id, proposal_number, project_name, created_by, status)
  VALUES (pg_temp.id('org'), 'SS-legacy', 'Legacy', pg_temp.id('user'), 'Draft') RETURNING id INTO legacy;
  INSERT INTO t_ids VALUES ('legacy', legacy);
  PERFORM pg_temp.refused('send on legacy', format('SELECT public.record_quote_send(%L)', jsonb_build_object('proposal_id', legacy)), 'not a quote proposal');

  -- Signing ------------------------------------------------------------------------------------------------------
  ASSERT pg_temp.sign(a.token_id) = 'revoked', 'a replaced link can''t be signed';
  ASSERT (SELECT status FROM public.proposals WHERE id = pg_temp.id('q')) = 'Submitted', 'still open';
  ASSERT pg_temp.sign(b.token_id) = 'ok', 'signed';
  SELECT * INTO r FROM public.proposals WHERE id = pg_temp.id('q');
  ASSERT r.status = 'Won' AND r.won_at IS NOT NULL AND r.won_variation_id = pg_temp.id('q.b') AND r.current_version_id = pg_temp.id('q.v2'), 'Won with the signed variation and version';
  ASSERT r.total_value = 40000.05, 'worth what was signed, not the dearer variation';
  SELECT * INTO r FROM public.proposal_signing_tokens WHERE id = b.token_id;
  ASSERT r.status = 'Signed' AND r.signed_at IS NOT NULL, 'link signed';
  ASSERT pg_temp.token_status(c.token_id) = 'Revoked' AND pg_temp.token_status(d.token_id) = 'Revoked', 'the other links are closed';
  ASSERT pg_temp.sign(b.token_id) = 'already_signed', 'the same link twice';
  ASSERT pg_temp.sign(c.token_id) = 'revoked', 'the second customer is refused';
  SELECT count(*) AS n, min(signing_token_id::text)::uuid AS token, min(organization_id::text)::uuid AS org, min(signer_email) AS email,
         min(signed_pdf_path) AS pdf, min(ip_address) AS ip INTO r FROM public.proposal_signatures WHERE proposal_id = pg_temp.id('q');
  ASSERT r.n = 1 AND r.token = b.token_id AND r.org = pg_temp.id('org') AND r.email = 'jane@hartwell.test' AND r.pdf = 'x/signed.pdf'
    AND r.ip = '203.0.113.9', 'exactly one signature, on the winning link';
  PERFORM pg_temp.refused('send on Won', format('SELECT public.record_quote_send(%L)', pg_temp.payload('q', 'v2', 'a', 'jane@hartwell.test')), 'This proposal is locked (won/rejected).');

  -- Marked won by hand, so its link is still open: without the status check the same send would just hand it back.
  PERFORM pg_temp.send('foreign', 'v2', 'a', 'jane@hartwell.test');
  UPDATE public.proposals SET status = 'Won' WHERE id = pg_temp.id('foreign');
  UPDATE public.proposals SET status = 'Paid' WHERE id = pg_temp.id('foreign');
  PERFORM pg_temp.refused('send on Paid', format('SELECT public.record_quote_send(%L)', pg_temp.payload('foreign', 'v2', 'a', 'jane@hartwell.test')), 'This proposal is locked (won/rejected).');

  -- Back to Draft: the link stays open but can't be signed until the proposal is sent again, and then it's the same link.
  SELECT * INTO a FROM pg_temp.send('draft', 'v2', 'a', 'jane@hartwell.test');
  PERFORM pg_temp.as_member();
  UPDATE public.proposals SET status = 'Draft' WHERE id = pg_temp.id('draft');
  PERFORM pg_temp.as_service();
  ASSERT pg_temp.token_status(a.token_id) = 'Pending', 'Draft leaves the link open';
  ASSERT pg_temp.sign(a.token_id) = 'closed', 'Draft can''t be signed';
  ASSERT pg_temp.token_status(a.token_id) = 'Pending' AND NOT EXISTS (SELECT 1 FROM public.proposal_signatures WHERE proposal_id = pg_temp.id('draft')), 'and nothing was written';
  SELECT * INTO again FROM pg_temp.send('draft', 'v2', 'a', 'jane@hartwell.test');
  ASSERT NOT again.is_new AND again.token_id = a.token_id, 'same link again';
  ASSERT (SELECT status FROM public.proposals WHERE id = pg_temp.id('draft')) = 'Submitted', 'resending the same document submits it';
  ASSERT pg_temp.sign(a.token_id) = 'ok', 'and the link works';

  -- On hold: nobody can sign. Off hold the same link works; sending from hold submits it.
  PERFORM set_config('role', 'postgres', true);
  PERFORM pg_temp.make_quote('hold', pg_temp.id('org'));
  PERFORM pg_temp.as_service();
  SELECT * INTO a FROM pg_temp.send('hold', 'v2', 'a', 'jane@hartwell.test');
  PERFORM pg_temp.as_member();
  UPDATE public.proposals SET status = 'On-Hold' WHERE id = pg_temp.id('hold');
  PERFORM pg_temp.as_service();
  ASSERT pg_temp.sign(a.token_id) = 'closed' AND pg_temp.token_status(a.token_id) = 'Pending', 'on hold can''t be signed, and the link stays';
  SELECT * INTO again FROM pg_temp.send('hold', 'v2', 'a', 'jane@hartwell.test');
  ASSERT NOT again.is_new AND (SELECT status FROM public.proposals WHERE id = pg_temp.id('hold')) = 'Submitted', 'sending from hold submits it';
  PERFORM pg_temp.as_member();
  UPDATE public.proposals SET status = 'On-Hold' WHERE id = pg_temp.id('hold');
  UPDATE public.proposals SET status = 'Submitted' WHERE id = pg_temp.id('hold');
  PERFORM pg_temp.as_service();
  ASSERT pg_temp.sign(a.token_id) = 'ok', 'off hold the same link signs';
  ASSERT (SELECT count(*) FROM public.projects WHERE proposal_id = pg_temp.id('hold')) = 1, 'a signature makes the project';

  -- Repriced but not resent: the customer's link still stands, and what they signed becomes current.
  UPDATE public.proposals SET current_version_id = pg_temp.id('old.v1') WHERE id = pg_temp.id('old');
  SELECT * INTO a FROM pg_temp.send('old', 'v1', 'a', 'jane@hartwell.test');
  UPDATE public.proposals SET current_version_id = pg_temp.id('old.v2') WHERE id = pg_temp.id('old');
  ASSERT pg_temp.sign(a.token_id) = 'ok', 'unreplaced link signs';
  ASSERT (SELECT current_version_id FROM public.proposals WHERE id = pg_temp.id('old')) = pg_temp.id('old.v1'), 'the signed version is current';

  SELECT * INTO a FROM pg_temp.send('exp', 'v2', 'a', 'jane@hartwell.test');
  UPDATE public.proposal_signing_tokens SET expires_at = now() - interval '1 minute' WHERE id = a.token_id;
  ASSERT pg_temp.sign(a.token_id) = 'expired', 'past its date';
  UPDATE public.proposal_signing_tokens SET expires_at = NULL, status = 'Expired' WHERE id = a.token_id;
  ASSERT pg_temp.sign(a.token_id) = 'expired', 'marked Expired';
  ASSERT (SELECT status FROM public.proposals WHERE id = pg_temp.id('exp')) = 'Submitted', 'expired link changes nothing';

  SELECT * INTO a FROM pg_temp.send('rej', 'v2', 'a', 'jane@hartwell.test');
  PERFORM pg_temp.as_member();
  UPDATE public.proposals SET status = 'Rejected' WHERE id = pg_temp.id('rej');
  PERFORM pg_temp.as_service();
  ASSERT pg_temp.sign(a.token_id) = 'closed', 'Rejected can''t be signed';
  ASSERT NOT EXISTS (SELECT 1 FROM public.proposal_signatures WHERE proposal_id IN (pg_temp.id('rej'), pg_temp.id('exp'))), 'no signature kept';
  PERFORM pg_temp.refused('unknown link', format('SELECT pg_temp.sign(%L)', gen_random_uuid()), 'not a quote signing link');

  -- References stay inside the proposal -------------------------------------------------------------------------
  FOREACH k IN ARRAY ARRAY['variation_id', 'proposal_version_id', 'render_id'] LOOP
    p := jsonb_build_object('variation_id', pg_temp.id('exp.a'), 'proposal_version_id', pg_temp.id('exp.v2'), 'render_id', pg_temp.id('exp.v2a'));
    p := p || jsonb_build_object(k, CASE k WHEN 'variation_id' THEN pg_temp.id('guard.a') WHEN 'render_id' THEN pg_temp.id('guard.v2a') ELSE pg_temp.id('guard.v2') END);
    PERFORM pg_temp.refused('another proposal''s ' || k, format('INSERT INTO public.proposal_signing_tokens
      (organization_id, proposal_id, client_email, total_cents, variation_id, proposal_version_id, render_id) VALUES (%L, %L, ''x@y.test'', 1, %L, %L, %L)',
      pg_temp.id('org'), pg_temp.id('exp'), p->>'variation_id', p->>'proposal_version_id', p->>'render_id'), 'violates foreign key');
  END LOOP;
  PERFORM pg_temp.refused('partly pinned', format('INSERT INTO public.proposal_signing_tokens (organization_id, proposal_id, client_email, variation_id)
    VALUES (%L, %L, ''x@y.test'', %L)', pg_temp.id('org'), pg_temp.id('exp'), pg_temp.id('exp.a')), 'A signing link names');
  -- Even the service role: the legacy send function can't put its kind of link on a quote, or the reverse.
  PERFORM pg_temp.refused('unpinned link on a quote', format('INSERT INTO public.proposal_signing_tokens (organization_id, proposal_id, client_email)
    VALUES (%L, %L, ''x@y.test'')', pg_temp.id('org'), pg_temp.id('exp')), 'A signing link names');
  PERFORM pg_temp.refused('pinned link on a legacy proposal', format('INSERT INTO public.proposal_signing_tokens
    (organization_id, proposal_id, client_email, total_cents, variation_id, proposal_version_id, render_id) VALUES (%L, %L, ''x@y.test'', 1, %L, %L, %L)',
    pg_temp.id('org'), legacy, pg_temp.id('exp.a'), pg_temp.id('exp.v2'), pg_temp.id('exp.v2a')), 'A signing link names');
  SELECT * INTO again FROM pg_temp.send('exp', 'v2', 'a', 'unpin@customer.test');
  PERFORM pg_temp.refused('unpinning a quote link', format('UPDATE public.proposal_signing_tokens
    SET proposal_version_id = NULL, variation_id = NULL, render_id = NULL, total_cents = NULL WHERE id = %L', again.token_id), 'A signing link names');

  -- A finished link stays finished, whoever writes: this is the late page view.
  FOREACH k IN ARRAY ARRAY['Revoked', 'Signed', 'Expired'] LOOP
    SELECT * INTO again FROM pg_temp.send('exp', 'v2', 'a', k || '@customer.test');
    UPDATE public.proposal_signing_tokens SET status = k WHERE id = again.token_id;
    FOREACH s IN ARRAY ARRAY['Pending', 'Viewed', 'Signed', 'Expired', 'Revoked'] LOOP
      CONTINUE WHEN s = k;
      PERFORM pg_temp.refused(k || ' -> ' || s, format('UPDATE public.proposal_signing_tokens SET status = %L, last_viewed_at = now() WHERE id = %L', s, again.token_id), 'This link is already');
    END LOOP;
  END LOOP;
  PERFORM pg_temp.refused('render on another proposal''s variation', format('UPDATE public.proposal_renders SET variation_id = %L WHERE id = %L',
    pg_temp.id('guard.a'), pg_temp.id('exp.v2a')), 'violates foreign key');
  PERFORM pg_temp.refused('render on another proposal''s version', format('UPDATE public.proposal_renders SET proposal_version_id = %L WHERE id = %L',
    pg_temp.id('guard.v2'), pg_temp.id('exp.v2a')), 'violates foreign key');

  -- What was sent can't be deleted from under its link; an unsent document outlives its variation.
  PERFORM pg_temp.refused('delete a sent variation', format('DELETE FROM public.proposal_variations WHERE id = %L', pg_temp.id('exp.a')), 'violates foreign key');
  PERFORM pg_temp.refused('delete a sent document', format('DELETE FROM public.proposal_renders WHERE id = %L', pg_temp.id('exp.v2a')), 'violates foreign key');
  DELETE FROM public.proposal_variations WHERE id = pg_temp.id('exp.b');
  ASSERT (SELECT variation_id IS NULL AND proposal_id IS NOT NULL FROM public.proposal_renders WHERE id = pg_temp.id('exp.v2b')), 'document kept, variation cleared';

  -- Members ------------------------------------------------------------------------------------------------------
  SELECT * INTO a FROM pg_temp.send('guard', 'v2', 'a', 'jane@hartwell.test');
  SELECT * INTO b FROM pg_temp.send('guard', 'v2', 'b', 'jane@hartwell.test');
  PERFORM pg_temp.as_member();
  ASSERT current_user = 'authenticated' AND auth.uid() = pg_temp.id('user'), 'running as a member';
  ASSERT pg_temp.token_status(a.token_id) = 'Pending', 'a member sees the link';

  PERFORM pg_temp.refused('member sends', format('SELECT public.record_quote_send(%L)', pg_temp.payload('guard', 'v2', 'a', 'x@y.test')), 'permission denied for function');
  PERFORM pg_temp.refused('member signs', format('SELECT public.accept_quote_signature(%L)', jsonb_build_object('token_id', a.token_id)), 'permission denied for function');
  PERFORM pg_temp.refused('member inserts an unpinned link', format('INSERT INTO public.proposal_signing_tokens (organization_id, proposal_id, client_email)
    VALUES (%L, %L, ''x@y.test'')', pg_temp.id('org'), pg_temp.id('guard')), 'Quote proposals are sent');
  -- RLS hides that proposal from them, so the guard must not rely on seeing it.
  PERFORM pg_temp.refused('member inserts a link on another org''s quote', format('INSERT INTO public.proposal_signing_tokens (organization_id, proposal_id, client_email)
    VALUES (%L, %L, ''x@y.test'')', pg_temp.id('org'), pg_temp.id('foreign')), 'Quote proposals are sent');

  FOREACH stmt IN ARRAY ARRAY[
    format('proposal_version_id = %L', pg_temp.id('guard.v1')), format('variation_id = %L', pg_temp.id('guard.b')),
    format('render_id = %L', pg_temp.id('guard.v2b')), 'total_cents = 1', 'unsigned_pdf_path = ''x/evil.pdf''', 'unsigned_pdf_url = ''https://evil.test/x.pdf''',
    'unsigned_pdf_hash = NULL', 'access_token = gen_random_uuid()', 'status = ''Signed''', 'status = ''Expired''', 'status = ''Viewed''',
    'expires_at = NULL', 'client_email = ''evil@y.test''', 'signature_positions = ''{}''', 'sent_by = NULL', 'sent_at = now() - interval ''1 day''',
    'signed_at = now()', 'status = ''Revoked'', expires_at = NULL',
    'proposal_version_id = NULL, variation_id = NULL, render_id = NULL, total_cents = NULL',
    format('proposal_version_id = NULL, variation_id = NULL, render_id = NULL, total_cents = NULL, proposal_id = %L', legacy)] LOOP
    PERFORM pg_temp.refused('member: ' || stmt, format('UPDATE public.proposal_signing_tokens SET %s WHERE id = %L', stmt, a.token_id), 'A sent link can''t be changed');
  END LOOP;

  -- Cancelling a link and its reminders is theirs to do; bringing it back isn't.
  UPDATE public.proposal_signing_tokens SET reminder_config = '{"enabled":false}', reminder_count = 1, last_reminder_sent_at = now() WHERE id = a.token_id;
  UPDATE public.proposal_signing_tokens SET status = 'Revoked' WHERE id = a.token_id;
  ASSERT pg_temp.token_status(a.token_id) = 'Revoked', 'a member can cancel a link';
  PERFORM pg_temp.refused('member reopens a link', format('UPDATE public.proposal_signing_tokens SET status = ''Pending'' WHERE id = %L', a.token_id), 'A sent link can''t be changed');

  -- Same member, same auth.uid(): only the role running the statement differs.
  PERFORM pg_temp.definer_touch(b.token_id);
  ASSERT (SELECT unsigned_pdf_hash FROM public.proposal_signing_tokens WHERE id = b.token_id) = 'set by definer', 'a trusted function is not a direct write';

  -- Legacy links: a member inserts and changes anything, as before.
  INSERT INTO public.proposal_signing_tokens (organization_id, proposal_id, client_email, unsigned_pdf_path, unsigned_pdf_hash)
  VALUES (pg_temp.id('org'), legacy, 'old@customer.test', 'x/1.pdf', 'a') RETURNING id INTO t;
  UPDATE public.proposal_signing_tokens SET expires_at = NULL, client_email = 'new@customer.test', sent_at = now(), unsigned_pdf_path = 'x/2.pdf', unsigned_pdf_url = 'https://x.test/2.pdf', unsigned_pdf_hash = 'b',
    access_token = gen_random_uuid(), status = 'Signed' WHERE id = t;
  UPDATE public.proposal_signing_tokens SET status = 'Pending' WHERE id = t;
  ASSERT (SELECT status = 'Pending' AND unsigned_pdf_path = 'x/2.pdf' AND num_nulls(proposal_version_id, variation_id, render_id, total_cents) = 4
          FROM public.proposal_signing_tokens WHERE id = t), 'legacy link updates';
  PERFORM pg_temp.refused('member moves a legacy link onto a quote', format('UPDATE public.proposal_signing_tokens SET proposal_id = %L WHERE id = %L', pg_temp.id('guard'), t), 'A sent link can''t be changed');
  PERFORM pg_temp.as_service();
  PERFORM pg_temp.refused('legacy link through the quote path', format('SELECT pg_temp.sign(%L)', t), 'not a quote signing link');
  UPDATE public.proposal_signing_tokens SET status = 'Signed', unsigned_pdf_path = 'x/3.pdf' WHERE id = b.token_id;
  ASSERT pg_temp.token_status(b.token_id) = 'Signed', 'the service role can change a quote link';
  PERFORM pg_temp.as_member();
  PERFORM pg_temp.refused('member revokes a signed link', format('UPDATE public.proposal_signing_tokens SET status = ''Revoked'' WHERE id = %L', b.token_id), 'A sent link can''t be changed');
END $$;

RESET ROLE;

-- Deleting a proposal takes everything with it: signed and Won, Rejected, and still open.
DO $$
DECLARE t text; n bigint; ids uuid[] := ARRAY[pg_temp.id('q'), pg_temp.id('rej'), pg_temp.id('exp')];
BEGIN
  FOREACH t IN ARRAY ARRAY['proposal_signing_tokens', 'proposal_signatures', 'proposal_renders', 'proposal_versions', 'proposal_variations'] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE proposal_id = ANY ($1)', t) INTO n USING ids;
    ASSERT n > 0, t || ' had rows';
  END LOOP;
  -- As the app does it: the member's own delete.
  PERFORM pg_temp.as_member();
  DELETE FROM public.proposals WHERE id = ANY (ids);
  PERFORM set_config('role', 'postgres', true);
  ASSERT NOT EXISTS (SELECT 1 FROM public.proposals WHERE id = ANY (ids)), 'proposals deleted';
  FOREACH t IN ARRAY ARRAY['proposal_signing_tokens', 'proposal_signatures', 'proposal_renders', 'proposal_versions', 'proposal_variations'] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE proposal_id = ANY ($1)', t) INTO n USING ids;
    ASSERT n = 0, t || ' removed with the proposal';
  END LOOP;

  ASSERT NOT EXISTS (SELECT 1 FROM unnest(ARRAY['anon', 'authenticated']) r, unnest(ARRAY['record_quote_send(jsonb)', 'accept_quote_signature(jsonb)']) f
                      WHERE has_function_privilege(r, 'public.' || f, 'EXECUTE')), 'service role only';
  RAISE NOTICE 'send and sign: all passed';
END $$;

ROLLBACK;
