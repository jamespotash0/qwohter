-- Drop the retired AI assistant ("Ada" / ai-workflow-agent). Its UI was never mounted after the
-- dashboard assistant and proposal chat replaced it; those log to proposal_ai_usage instead.
-- Safe before the new frontend ships: main has the assistant commented out and reads none of this.
-- Afterwards delete the ai-workflow-agent and ai-scheduled-analysis functions (DEPLOY_BID_QUOTING.md step 3).

DROP VIEW IF EXISTS public.proposals_needing_ai_attention;
DROP VIEW IF EXISTS public.ai_feedback_analytics;

-- CASCADE takes the tables' own triggers and policies with them.
DROP TABLE IF EXISTS public.ai_user_feedback CASCADE;
DROP TABLE IF EXISTS public.ai_capability_gaps CASCADE;
DROP TABLE IF EXISTS public.ai_messages CASCADE;
DROP TABLE IF EXISTS public.ai_suggestions CASCADE;
DROP TABLE IF EXISTS public.ai_agent_runs CASCADE;

DROP FUNCTION IF EXISTS public.get_organization_pending_ai_suggestions(uuid);
DROP FUNCTION IF EXISTS public.update_proposal_ai_suggestions_count();

ALTER TABLE public.proposals
  DROP COLUMN IF EXISTS ai_last_analyzed_at,
  DROP COLUMN IF EXISTS ai_pending_suggestions_count;
