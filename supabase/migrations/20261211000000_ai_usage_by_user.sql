-- Who made each AI call (for the per-person hourly limit), and a super-admin cost report across companies.

ALTER TABLE public.proposal_ai_usage ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS proposal_ai_usage_user_created_idx ON public.proposal_ai_usage (user_id, created_at);
-- Calls from before `call` existed were all the proposal writer's.
UPDATE public.proposal_ai_usage SET call = 'document' WHERE call IS NULL;

-- One row per company, person, feature and model in the range. Empty for anyone but a super admin.
CREATE OR REPLACE FUNCTION public.admin_ai_costs(p_from timestamptz, p_to timestamptz)
RETURNS TABLE (
  organization_id uuid, organization_name text, seats bigint, user_id uuid, user_name text,
  call text, model text, calls bigint, input_tokens bigint, output_tokens bigint, cost_usd numeric
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.organization_id, o.name,
         (SELECT count(*) FROM public.memberships m WHERE m.organization_id = u.organization_id AND m.status = 'Active'),
         u.user_id, coalesce(nullif(p.full_name, ''), p.email),
         u.call, u.model, count(*), sum(u.input_tokens)::bigint, sum(u.output_tokens)::bigint, sum(u.cost_usd)
    FROM public.proposal_ai_usage u
    LEFT JOIN public.organizations o ON o.id = u.organization_id
    LEFT JOIN public.profiles p ON p.id = u.user_id
   WHERE public.is_super_admin() AND u.created_at >= p_from AND u.created_at < p_to
   GROUP BY u.organization_id, o.name, u.user_id, p.full_name, p.email, u.call, u.model;
$$;
REVOKE ALL ON FUNCTION public.admin_ai_costs(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_ai_costs(timestamptz, timestamptz) TO authenticated;
