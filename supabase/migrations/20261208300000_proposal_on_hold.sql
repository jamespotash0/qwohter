-- On-Hold: a proposal paused before a decision. It can still be edited, and sending it makes it Submitted.
-- Its open links can't be signed meanwhile: accept_quote_signature only takes Submitted. Safe to run twice.
ALTER TABLE public.proposals DROP CONSTRAINT IF EXISTS proposals_status_check;
ALTER TABLE public.proposals ADD CONSTRAINT proposals_status_check
  CHECK (status IN ('Draft', 'Submitted', 'On-Hold', 'Won', 'Rejected', 'Paid', 'Incomplete', 'Pending Approval'));

-- As in 20261206400000, plus On-Hold where it named Draft. CREATE OR REPLACE keeps its grants (service_role only).
CREATE OR REPLACE FUNCTION public.record_quote_send(p jsonb)
RETURNS TABLE (token_id uuid, access_token uuid, is_new boolean)
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  prop public.proposals;
  v_version uuid := (p->>'version_id')::uuid;
  v_variation uuid := (p->>'variation_id')::uuid;
  v_render uuid := (p->>'render_id')::uuid;
  v_total bigint := (p->>'total_cents')::bigint;
  v_email text := p->>'client_email';
BEGIN
  -- Without this lock a double click makes two links, and a newer version or a signature can land mid-send.
  SELECT * INTO prop FROM public.proposals WHERE id = (p->>'proposal_id')::uuid FOR UPDATE;
  IF prop.flow IS DISTINCT FROM 'quote' THEN RAISE EXCEPTION 'not a quote proposal'; END IF;
  IF coalesce(prop.status, '') NOT IN ('Draft', 'Submitted', 'On-Hold') THEN
    RAISE EXCEPTION 'This proposal is locked (won/rejected).' USING ERRCODE = 'check_violation';
  END IF;
  -- Null = null must not pass: it would insert a link pinned to nothing.
  IF v_version IS NULL OR v_version IS DISTINCT FROM prop.current_version_id THEN RAISE EXCEPTION 'stale version'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.proposal_renders r WHERE r.id = v_render AND r.proposal_id = prop.id
                    AND r.variation_id = v_variation AND r.proposal_version_id = v_version) THEN
    RAISE EXCEPTION 'document does not match this version and variation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.proposal_versions v WHERE v.id = v_version AND v.proposal_id = prop.id
                    AND v.totals->'variations' @> jsonb_build_array(jsonb_build_object('variationId', v_variation, 'sellCents', v_total))) THEN
    RAISE EXCEPTION 'total does not match this version';
  END IF;

  SELECT t.id, t.access_token, false INTO token_id, access_token, is_new
    FROM public.proposal_signing_tokens t
   WHERE t.proposal_id = prop.id AND t.render_id = v_render AND t.proposal_version_id = v_version AND t.variation_id = v_variation
     AND lower(t.client_email) = lower(v_email)
     AND t.status IN ('Pending', 'Viewed') AND (t.expires_at IS NULL OR t.expires_at > now())
   ORDER BY t.created_at DESC LIMIT 1;
  IF FOUND THEN
    -- Moved back to Draft or put on hold, the open link signs as 'closed'; sending it again is what makes it work.
    UPDATE public.proposals SET status = 'Submitted', submitted_at = coalesce(submitted_at, now()), updated_at = now()
     WHERE id = prop.id AND status IN ('Draft', 'On-Hold');
    RETURN NEXT;
    RETURN;
  END IF;

  UPDATE public.proposal_signing_tokens t SET status = 'Revoked'
   WHERE t.proposal_id = prop.id AND t.status IN ('Pending', 'Viewed')
     AND (t.proposal_version_id IS DISTINCT FROM v_version
       OR (t.variation_id = v_variation AND lower(t.client_email) = lower(v_email)));

  INSERT INTO public.proposal_signing_tokens AS t (
    organization_id, proposal_id, proposal_version_id, variation_id, render_id, total_cents, client_email, client_name,
    client_company, unsigned_pdf_path, unsigned_pdf_hash, signature_positions, expires_at, sent_by)
  VALUES (
    prop.organization_id, prop.id, v_version, v_variation, v_render, v_total, v_email, p->>'client_name',
    p->>'client_company', p->>'pdf_path', p->>'pdf_hash', nullif(p->'signature_positions', 'null'::jsonb),
    (p->>'expires_at')::timestamptz, (p->>'sent_by')::uuid)
  RETURNING t.id, t.access_token, true INTO token_id, access_token, is_new;

  UPDATE public.proposals SET status = 'Submitted', submitted_at = coalesce(submitted_at, now()), updated_at = now() WHERE id = prop.id;
  RETURN NEXT;
END $$;
