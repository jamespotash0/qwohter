-- A quote's own deposit, validity and payment terms, set on the dealer's request; the kit's terms fill the rest.
ALTER TABLE public.proposal_renders
  ADD COLUMN IF NOT EXISTS terms_overrides jsonb NOT NULL DEFAULT '{}'::jsonb;
