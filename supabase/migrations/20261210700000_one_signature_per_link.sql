-- A signing link can be signed once. Old-editor links inserted without a lock, so two
-- simultaneous submits could both save. Existing duplicates are left alone and reported.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.proposal_signatures GROUP BY signing_token_id HAVING count(*) > 1) THEN
    RAISE WARNING 'proposal_signatures has links signed more than once; unique index not created. Review them, then rerun.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS proposal_signatures_one_per_link ON public.proposal_signatures (signing_token_id);
  END IF;
END $$;
