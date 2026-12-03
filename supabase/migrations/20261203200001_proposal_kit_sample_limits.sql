-- Samples go to the model as PDFs: cap the file size and count where the browser can't skip it.
UPDATE storage.buckets
SET file_size_limit = 10485760, allowed_mime_types = ARRAY['application/pdf']
WHERE id = 'proposal-kit-samples';

CREATE OR REPLACE FUNCTION public.proposal_kit_samples_limit()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  -- Serialise per org so two uploads at once can't both pass the count.
  PERFORM pg_advisory_xact_lock(hashtext('proposal_kit_samples:' || NEW.organization_id::text));
  IF (SELECT count(*) FROM public.proposal_kit_samples WHERE organization_id = NEW.organization_id) >= 5 THEN
    RAISE EXCEPTION 'Keep it to 5 samples; remove one first.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS proposal_kit_samples_limit ON public.proposal_kit_samples;
CREATE TRIGGER proposal_kit_samples_limit BEFORE INSERT ON public.proposal_kit_samples
  FOR EACH ROW EXECUTE FUNCTION public.proposal_kit_samples_limit();
