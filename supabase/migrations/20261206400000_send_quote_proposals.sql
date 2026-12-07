-- Send and sign for quote proposals: a signing link is pinned to one priced version, one variation and one
-- document, and a send or a signature is one transaction. Legacy links and renders keep nulls and behave as before.

-- Targets for the same-proposal references below. Names match the ones earlier migrations may already have made.
CREATE UNIQUE INDEX IF NOT EXISTS proposal_variations_id_proposal_key ON public.proposal_variations (id, proposal_id);
CREATE UNIQUE INDEX IF NOT EXISTS proposal_versions_id_proposal_key ON public.proposal_versions (id, proposal_id);
CREATE UNIQUE INDEX IF NOT EXISTS proposal_renders_id_proposal_key ON public.proposal_renders (id, proposal_id);

ALTER TABLE public.proposal_renders
  ADD COLUMN IF NOT EXISTS variation_id uuid,
  ADD COLUMN IF NOT EXISTS proposal_version_id uuid;

-- A document outlives its variation or version, like quote files do.
ALTER TABLE public.proposal_renders DROP CONSTRAINT IF EXISTS proposal_renders_variation_fkey;
ALTER TABLE public.proposal_renders ADD CONSTRAINT proposal_renders_variation_fkey
  FOREIGN KEY (variation_id, proposal_id) REFERENCES public.proposal_variations(id, proposal_id) ON DELETE SET NULL (variation_id);
ALTER TABLE public.proposal_renders DROP CONSTRAINT IF EXISTS proposal_renders_proposal_version_fkey;
ALTER TABLE public.proposal_renders ADD CONSTRAINT proposal_renders_proposal_version_fkey
  FOREIGN KEY (proposal_version_id, proposal_id) REFERENCES public.proposal_versions(id, proposal_id) ON DELETE SET NULL (proposal_version_id);

ALTER TABLE public.proposal_signing_tokens
  ADD COLUMN IF NOT EXISTS proposal_version_id uuid,
  ADD COLUMN IF NOT EXISTS variation_id uuid,
  ADD COLUMN IF NOT EXISTS render_id uuid,
  ADD COLUMN IF NOT EXISTS total_cents bigint;

ALTER TABLE public.proposal_signing_tokens DROP CONSTRAINT IF EXISTS proposal_signing_tokens_quote_pin_check;
ALTER TABLE public.proposal_signing_tokens ADD CONSTRAINT proposal_signing_tokens_quote_pin_check
  CHECK (num_nulls(proposal_version_id, variation_id, render_id, total_cents) IN (0, 4));

-- NO ACTION: what a customer was sent can't be deleted on its own. Deleting the whole proposal still works,
-- because the check runs after the cascade has removed the links too.
ALTER TABLE public.proposal_signing_tokens DROP CONSTRAINT IF EXISTS proposal_signing_tokens_proposal_version_fkey;
ALTER TABLE public.proposal_signing_tokens ADD CONSTRAINT proposal_signing_tokens_proposal_version_fkey
  FOREIGN KEY (proposal_version_id, proposal_id) REFERENCES public.proposal_versions(id, proposal_id);
ALTER TABLE public.proposal_signing_tokens DROP CONSTRAINT IF EXISTS proposal_signing_tokens_variation_fkey;
ALTER TABLE public.proposal_signing_tokens ADD CONSTRAINT proposal_signing_tokens_variation_fkey
  FOREIGN KEY (variation_id, proposal_id) REFERENCES public.proposal_variations(id, proposal_id);
ALTER TABLE public.proposal_signing_tokens DROP CONSTRAINT IF EXISTS proposal_signing_tokens_render_fkey;
ALTER TABLE public.proposal_signing_tokens ADD CONSTRAINT proposal_signing_tokens_render_fkey
  FOREIGN KEY (render_id, proposal_id) REFERENCES public.proposal_renders(id, proposal_id);

-- For every role, the service role included: a link is pinned exactly when its proposal is a quote, and a finished
-- quote link stays finished (a late page view would otherwise write Viewed over Revoked).
-- Both functions are SECURITY DEFINER because RLS would hide another organization's proposal, and its flow.
CREATE OR REPLACE FUNCTION public.signing_token_rules() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE is_quote boolean := (SELECT flow = 'quote' FROM public.proposals WHERE id = NEW.proposal_id);
BEGIN
  IF TG_OP = 'INSERT' OR (NEW.proposal_id, NEW.proposal_version_id, NEW.variation_id, NEW.render_id, NEW.total_cents)
       IS DISTINCT FROM (OLD.proposal_id, OLD.proposal_version_id, OLD.variation_id, OLD.render_id, OLD.total_cents) THEN
    IF num_nulls(NEW.proposal_version_id, NEW.variation_id, NEW.render_id, NEW.total_cents) <> (CASE WHEN is_quote THEN 0 ELSE 4 END) THEN
      RAISE EXCEPTION 'A signing link names its version, variation, document and total on a quote proposal, and only there.'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND is_quote AND OLD.status IN ('Revoked', 'Signed', 'Expired') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'This link is already %.', lower(OLD.status) USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.signing_token_rules() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS proposal_signing_tokens_rules ON public.proposal_signing_tokens;
CREATE TRIGGER proposal_signing_tokens_rules BEFORE INSERT OR UPDATE ON public.proposal_signing_tokens
  FOR EACH ROW EXECUTE FUNCTION public.signing_token_rules();

-- Members may cancel an open quote link and change its reminders. An allowlist, so a new column starts out protected.
CREATE OR REPLACE FUNCTION public.quote_signing_token_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE allowed text[] := ARRAY['status', 'reminder_config', 'last_reminder_sent_at', 'reminder_count', 'updated_at'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM public.proposals WHERE id = NEW.proposal_id AND flow = 'quote') THEN
      RAISE EXCEPTION 'Quote proposals are sent from their workspace.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  -- Both sides, so a legacy link can't move onto a quote proposal either.
  IF EXISTS (SELECT 1 FROM public.proposals WHERE id IN (OLD.proposal_id, NEW.proposal_id) AND flow = 'quote')
     AND (to_jsonb(NEW) - allowed IS DISTINCT FROM to_jsonb(OLD) - allowed
       OR (NEW.status IS DISTINCT FROM OLD.status AND NOT (NEW.status = 'Revoked' AND OLD.status IN ('Pending', 'Viewed')))) THEN
    RAISE EXCEPTION 'A sent link can''t be changed, only cancelled.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.quote_signing_token_guard() FROM PUBLIC, anon, authenticated;

-- The caller is checked in WHEN, which runs as whoever issued the statement. Inside the SECURITY DEFINER function
-- current_user is always its owner, and auth.uid() can't tell a member's own write from a trusted function's.
DROP TRIGGER IF EXISTS proposal_signing_tokens_quote_guard ON public.proposal_signing_tokens;
CREATE TRIGGER proposal_signing_tokens_quote_guard BEFORE INSERT OR UPDATE ON public.proposal_signing_tokens
  FOR EACH ROW WHEN (current_user IN ('authenticated', 'anon')) EXECUTE FUNCTION public.quote_signing_token_guard();

-- Records one send. Sending the same document to the same customer again returns the link they already have.
-- Lock order here and in accept_quote_signature: proposal, then links.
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
  IF coalesce(prop.status, '') NOT IN ('Draft', 'Submitted') THEN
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
    -- Moved back to Draft, the open link signs as 'closed'; sending it again is what makes it work.
    UPDATE public.proposals SET status = 'Submitted', submitted_at = coalesce(submitted_at, now()), updated_at = now()
     WHERE id = prop.id AND status = 'Draft';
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

-- Takes a customer's signature and wins the proposal, or says why not and writes nothing.
CREATE OR REPLACE FUNCTION public.accept_quote_signature(p jsonb) RETURNS text
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  prop public.proposals;
  tok public.proposal_signing_tokens;
BEGIN
  -- Without this lock two customers signing at once both see Submitted and both win.
  -- The link is read unlocked here only to find its proposal.
  SELECT * INTO prop FROM public.proposals
   WHERE id = (SELECT t.proposal_id FROM public.proposal_signing_tokens t WHERE t.id = (p->>'token_id')::uuid) FOR UPDATE;
  -- Without this lock a member's cancel can land after the checks, and the customer gets an error instead of 'revoked'.
  SELECT * INTO tok FROM public.proposal_signing_tokens WHERE id = (p->>'token_id')::uuid AND proposal_id = prop.id FOR UPDATE;
  IF tok.proposal_version_id IS NULL OR prop.flow IS DISTINCT FROM 'quote' THEN RAISE EXCEPTION 'not a quote signing link'; END IF;

  -- The link's own state first: someone whose link was replaced should hear that, not that the proposal closed.
  IF tok.status = 'Signed' THEN RETURN 'already_signed'; END IF;
  IF tok.status = 'Revoked' THEN RETURN 'revoked'; END IF;
  IF tok.status = 'Expired' OR tok.expires_at <= now() THEN RETURN 'expired'; END IF;
  IF prop.status IS DISTINCT FROM 'Submitted' THEN RETURN 'closed'; END IF;

  INSERT INTO public.proposal_signatures (
    organization_id, proposal_id, signing_token_id, signer_name, signer_email, signer_company,
    signature_type, signature_data, signature_font, signed_pdf_path, ip_address, user_agent)
  VALUES (
    tok.organization_id, prop.id, tok.id, p->>'signer_name', p->>'signer_email', p->>'signer_company',
    p->>'signature_type', p->>'signature_data', p->>'signature_font', p->>'signed_pdf_path', p->>'ip_address', p->>'user_agent');
  UPDATE public.proposal_signing_tokens SET status = 'Signed', signed_at = now() WHERE id = tok.id;
  UPDATE public.proposal_signing_tokens SET status = 'Revoked'
   WHERE proposal_id = prop.id AND id <> tok.id AND status IN ('Pending', 'Viewed');
  UPDATE public.proposals
     SET status = 'Won', won_at = now(), won_variation_id = tok.variation_id, current_version_id = tok.proposal_version_id,
         -- Apply left the highest variation's price here; what was signed is what the job is worth. Tax is included in both.
         total_value = tok.total_cents / 100.0, updated_at = now()
   WHERE id = prop.id;
  RETURN 'ok';
END $$;

REVOKE ALL ON FUNCTION public.record_quote_send(jsonb), public.accept_quote_signature(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_quote_send(jsonb), public.accept_quote_signature(jsonb) TO service_role;
