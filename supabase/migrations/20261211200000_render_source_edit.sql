-- 'edit': a document change the dealer made themselves (typed text, or undoing part of an AI edit). No model ran.
ALTER TABLE public.proposal_renders DROP CONSTRAINT IF EXISTS proposal_renders_source_check;
ALTER TABLE public.proposal_renders ADD CONSTRAINT proposal_renders_source_check
  CHECK (source IN ('draft', 'patch', 'refill', 'edit'));
