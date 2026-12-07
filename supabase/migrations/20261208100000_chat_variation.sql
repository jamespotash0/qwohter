-- The variation each chat message and wording request was about.
ALTER TABLE public.proposal_messages
  ADD COLUMN IF NOT EXISTS variation_id uuid,
  -- The wording half of "take 5% off and say so in the intro"; runs when the price is applied.
  ADD COLUMN IF NOT EXISTS then_wording text;
ALTER TABLE public.proposal_messages DROP CONSTRAINT IF EXISTS proposal_messages_variation_fkey;
ALTER TABLE public.proposal_messages ADD CONSTRAINT proposal_messages_variation_fkey
  FOREIGN KEY (variation_id, proposal_id) REFERENCES public.proposal_variations(id, proposal_id) ON DELETE SET NULL (variation_id);
CREATE INDEX IF NOT EXISTS proposal_messages_variation_idx ON public.proposal_messages (variation_id);

ALTER TABLE public.ai_prompts ADD COLUMN IF NOT EXISTS variation_id uuid;
-- Its own FK too, like render_id: deleting a proposal nulls proposal_id first, and the pair then stops matching.
ALTER TABLE public.ai_prompts DROP CONSTRAINT IF EXISTS ai_prompts_variation_id_fkey;
ALTER TABLE public.ai_prompts ADD CONSTRAINT ai_prompts_variation_id_fkey
  FOREIGN KEY (variation_id) REFERENCES public.proposal_variations(id) ON DELETE SET NULL;
ALTER TABLE public.ai_prompts DROP CONSTRAINT IF EXISTS ai_prompts_variation_fkey;
ALTER TABLE public.ai_prompts ADD CONSTRAINT ai_prompts_variation_fkey
  FOREIGN KEY (variation_id, proposal_id) REFERENCES public.proposal_variations(id, proposal_id) ON DELETE SET NULL (variation_id);
CREATE INDEX IF NOT EXISTS ai_prompts_variation_idx ON public.ai_prompts (variation_id);
CREATE INDEX IF NOT EXISTS ai_prompts_proposal_idx ON public.ai_prompts (proposal_id, created_at) WHERE surface = 'document';
ALTER TABLE public.ai_prompts DROP CONSTRAINT IF EXISTS ai_prompts_document_only;
ALTER TABLE public.ai_prompts ADD CONSTRAINT ai_prompts_document_only
  CHECK (surface = 'document' OR (proposal_id IS NULL AND render_id IS NULL AND variation_id IS NULL));
