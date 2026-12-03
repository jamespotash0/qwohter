-- Default proposal terms the setup assistant keeps: { depositPct?, validityDays?, paymentTerms? }.
ALTER TABLE public.proposal_kits ADD COLUMN IF NOT EXISTS terms jsonb NOT NULL DEFAULT '{}'::jsonb;
