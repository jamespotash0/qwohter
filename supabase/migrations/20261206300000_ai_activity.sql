-- AI activity: who prompted the assistants and what came of it.
-- Dashboard, proposal-style and document prompts are stored here. The proposal chat already keeps its own
-- (proposal_messages, proposal_versions). Two readers (James, 2026-12-06):
--   list_ai_activity()      Settings, company-wide, Owner/Admin only
--   proposal_ai_history()   a proposal's History tab, every active member; never shows dashboard prompts

-- Lets a row be tied to a document of its own proposal only.
CREATE UNIQUE INDEX IF NOT EXISTS proposal_renders_id_proposal_key ON public.proposal_renders (id, proposal_id);

CREATE TABLE IF NOT EXISTS public.ai_prompts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  -- Kept so the entry still names someone whose account is gone.
  user_name text,
  surface text NOT NULL CHECK (surface IN ('dashboard', 'proposal_style', 'document')),
  prompt text NOT NULL,
  reply text,
  failed boolean NOT NULL DEFAULT false,
  -- 'document' prompts: the proposal, and the document the edit produced (null = nothing changed).
  proposal_id uuid,
  -- Its own FK too: deleting a proposal nulls proposal_id first, and the pair below then stops matching.
  render_id uuid REFERENCES public.proposal_renders(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_prompts_proposal_org_fkey FOREIGN KEY (proposal_id, organization_id)
    REFERENCES public.proposals(id, organization_id) ON DELETE SET NULL (proposal_id),
  CONSTRAINT ai_prompts_render_fkey FOREIGN KEY (render_id, proposal_id)
    REFERENCES public.proposal_renders(id, proposal_id) ON DELETE SET NULL (render_id),
  CONSTRAINT ai_prompts_document_only CHECK (surface = 'document' OR (proposal_id IS NULL AND render_id IS NULL))
);
CREATE INDEX IF NOT EXISTS ai_prompts_org_idx ON public.ai_prompts (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_prompts_user_idx ON public.ai_prompts (user_id);
CREATE INDEX IF NOT EXISTS ai_prompts_proposal_idx ON public.ai_prompts (proposal_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_prompts_render_idx ON public.ai_prompts (render_id);

CREATE TABLE IF NOT EXISTS public.ai_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prompt_id uuid NOT NULL REFERENCES public.ai_prompts(id) ON DELETE CASCADE,
  type text NOT NULL,
  summary text NOT NULL,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- confirmed = clicked, result not reported (e.g. the tab closed mid-save).
  state text NOT NULL DEFAULT 'proposed' CHECK (state IN ('proposed', 'confirmed', 'done', 'failed', 'cancelled')),
  -- One line per change, "Due date: Dec 8 → Dec 12"; same shape as proposal_versions.diff.
  changes text[] NOT NULL DEFAULT '{}',
  record_href text,
  record_label text,
  -- The proposal it changed, for that proposal's History.
  proposal_id uuid REFERENCES public.proposals(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_actions_prompt_idx ON public.ai_actions (prompt_id);
CREATE INDEX IF NOT EXISTS ai_actions_proposal_idx ON public.ai_actions (proposal_id);

ALTER TABLE public.ai_prompts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_actions ENABLE ROW LEVEL SECURITY;

-- A dashboard prompt can be about anything, so only owners and admins read them. A document prompt is
-- about its proposal, so the whole team can. No write policies:
-- edge functions insert with the service role, and decide_ai_action() is the only way to move an action on.
DROP POLICY IF EXISTS "Owners and admins view AI prompts" ON public.ai_prompts;
CREATE POLICY "Owners and admins view AI prompts" ON public.ai_prompts FOR SELECT TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner', 'Admin']));
DROP POLICY IF EXISTS "Members view document prompts" ON public.ai_prompts;
CREATE POLICY "Members view document prompts" ON public.ai_prompts FOR SELECT TO authenticated
  USING (surface = 'document' AND proposal_id IS NOT NULL AND public.is_active_member((SELECT auth.uid()), organization_id));
DROP POLICY IF EXISTS "View actions of visible AI prompts" ON public.ai_actions;
CREATE POLICY "View actions of visible AI prompts" ON public.ai_actions FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.ai_prompts p WHERE p.id = prompt_id));

REVOKE ALL ON public.ai_prompts, public.ai_actions FROM anon, authenticated;
GRANT SELECT ON public.ai_prompts, public.ai_actions TO authenticated;
GRANT ALL ON public.ai_prompts, public.ai_actions TO service_role;

-- Only the person who prompted can decide, and each step happens once.
CREATE OR REPLACE FUNCTION public.decide_ai_action(
  p_id uuid, p_state text, p_changes text[] DEFAULT '{}', p_href text DEFAULT NULL, p_label text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.ai_actions a
     SET state = p_state, changes = coalesce(p_changes, '{}'), record_href = p_href, record_label = p_label, decided_at = now(),
         -- Same org only, whatever link the app sent.
         proposal_id = (SELECT pp.id FROM public.proposals pp WHERE pp.organization_id = p.organization_id AND p_href = '/bids/' || pp.id::text)
    FROM public.ai_prompts p
   WHERE a.id = p_id AND p.id = a.prompt_id
     AND p.user_id = (SELECT auth.uid())
     AND public.is_active_member((SELECT auth.uid()), p.organization_id)
     AND ((a.state IN ('proposed', 'failed') AND p_state IN ('confirmed', 'cancelled'))
       OR (a.state = 'confirmed' AND p_state IN ('done', 'failed')));
  IF NOT FOUND THEN RAISE EXCEPTION 'This was already handled.'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.decide_ai_action(uuid, text, text[], text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_ai_action(uuid, text, text[], text, text) TO authenticated;

-- Which prompt a reply answers, so two people chatting at once are never mixed up.
ALTER TABLE public.proposal_messages
  ADD COLUMN IF NOT EXISTS reply_to uuid REFERENCES public.proposal_messages(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS proposal_messages_reply_to_idx ON public.proposal_messages (reply_to);
CREATE INDEX IF NOT EXISTS proposal_messages_prompts_idx ON public.proposal_messages (organization_id, created_at DESC) WHERE role = 'user';

-- Replies from before reply_to: the next message in the proposal, when that is an assistant one.
UPDATE public.proposal_messages r
   SET reply_to = x.prev_id
  FROM (SELECT id, role, lag(id) OVER w AS prev_id, lag(role) OVER w AS prev_role
          FROM public.proposal_messages WINDOW w AS (PARTITION BY proposal_id ORDER BY created_at, id)) x
 WHERE r.id = x.id AND r.reply_to IS NULL AND x.role = 'assistant' AND x.prev_role = 'user';

-- One page of the company-wide feed, newest first. SECURITY INVOKER: the tables' RLS applies.
CREATE OR REPLACE FUNCTION public.list_ai_activity(
  p_org uuid, p_user uuid DEFAULT NULL, p_surface text DEFAULT NULL, p_changes_only boolean DEFAULT false,
  p_from timestamptz DEFAULT NULL, p_before timestamptz DEFAULT NULL, p_limit integer DEFAULT 30
) RETURNS TABLE (
  id uuid, surface text, user_id uuid, user_name text, prompt text, reply text, failed boolean,
  created_at timestamptz, proposal_id uuid, proposal_label text, actions jsonb
)
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH page AS (
    SELECT p.id, p.surface, p.user_id, p.user_name, p.prompt, p.reply, p.failed, p.created_at, p.proposal_id, p.render_id
      FROM public.ai_prompts p
     -- Members can read document prompts and proposal_messages, so the Owner/Admin rule is stated here.
     WHERE (SELECT public.has_org_role((SELECT auth.uid()), p_org, ARRAY['Owner', 'Admin']))
       AND p.organization_id = p_org
       AND (p_user IS NULL OR p.user_id = p_user)
       AND (p_surface IS NULL OR p.surface = p_surface)
       AND (p_from IS NULL OR p.created_at >= p_from)
       AND (p_before IS NULL OR p.created_at < p_before)
       AND (NOT p_changes_only OR p.render_id IS NOT NULL OR EXISTS (
         SELECT 1 FROM public.ai_actions a WHERE a.prompt_id = p.id AND a.state = 'done' AND cardinality(a.changes) > 0))
    UNION ALL
    SELECT m.id, 'proposal', m.created_by, NULL, m.content, r.content, false, m.created_at, m.proposal_id, NULL
      FROM public.proposal_messages m
      LEFT JOIN LATERAL (SELECT x.content, x.version_id FROM public.proposal_messages x WHERE x.reply_to = m.id ORDER BY x.created_at LIMIT 1) r ON true
     WHERE (SELECT public.has_org_role((SELECT auth.uid()), p_org, ARRAY['Owner', 'Admin']))
       AND m.organization_id = p_org AND m.role = 'user'
       AND (p_user IS NULL OR m.created_by = p_user)
       AND (p_surface IS NULL OR p_surface = 'proposal')
       AND (p_from IS NULL OR m.created_at >= p_from)
       AND (p_before IS NULL OR m.created_at < p_before)
       AND (NOT p_changes_only OR r.version_id IS NOT NULL)
    ORDER BY created_at DESC
    LIMIT least(greatest(p_limit, 1), 100)
  )
  SELECT s.id, s.surface, s.user_id, coalesce(nullif(pr.full_name, ''), pr.email, s.user_name, 'Former member'),
         s.prompt, s.reply, s.failed, s.created_at, s.proposal_id,
         nullif(concat_ws(' ', pp.proposal_number, pp.project_name), ''),
         coalesce(CASE s.surface
           WHEN 'proposal' THEN chat.actions
           WHEN 'document' THEN CASE WHEN d.id IS NOT NULL THEN jsonb_build_array(jsonb_build_object(
             'id', d.id, 'type', 'document', 'summary', 'Document ' || d.version, 'state', 'done', 'changes', '[]'::jsonb)) END
           ELSE acts.actions END, '[]'::jsonb)
    FROM page s
    LEFT JOIN public.profiles pr ON pr.id = s.user_id
    LEFT JOIN public.proposals pp ON pp.id = s.proposal_id
    LEFT JOIN public.proposal_renders d ON d.id = s.render_id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('id', a.id, 'type', a.type, 'summary', a.summary, 'state', a.state,
               'changes', to_jsonb(a.changes), 'href', a.record_href, 'label', a.record_label) ORDER BY a.created_at, a.id) AS actions
        FROM public.ai_actions a WHERE a.prompt_id = s.id
    ) acts ON s.surface <> 'proposal'
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('id', r.id, 'type', 'price_change',
               'summary', CASE WHEN v.id IS NULL THEN 'Pricing change' ELSE 'Version ' || v.number END,
               'state', CASE r.state WHEN 'applied' THEN 'done' WHEN 'rejected' THEN 'cancelled' ELSE 'proposed' END,
               'changes', CASE WHEN jsonb_typeof(v.diff) = 'array' THEN v.diff ELSE '[]'::jsonb END,
               -- Anyone on the team can apply a suggestion, not only the person who asked.
               'by', coalesce(nullif(vb.full_name, ''), vb.email))) AS actions
        FROM public.proposal_messages r
        LEFT JOIN public.proposal_versions v ON v.id = r.version_id
        LEFT JOIN public.profiles vb ON vb.id = v.created_by
       WHERE r.reply_to = s.id AND r.state IS NOT NULL
    ) chat ON s.surface = 'proposal'
   ORDER BY s.created_at DESC
$$;
REVOKE ALL ON FUNCTION public.list_ai_activity(uuid, uuid, text, boolean, timestamptz, timestamptz, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_ai_activity(uuid, uuid, text, boolean, timestamptz, timestamptz, integer) TO authenticated;

-- One proposal's AI history for any active member: chat prompts with the version they led to, document
-- prompts with the document they led to, and
-- changes made from the dashboard (who and what, without the prompt, reply or the model's summary).
-- SECURITY DEFINER because members can't read ai_actions; the WHERE on is_active_member is the gate.
CREATE OR REPLACE FUNCTION public.proposal_ai_history(p_proposal uuid)
RETURNS TABLE (
  id uuid, source text, user_name text, prompt text, state text, version_number integer, totals jsonb,
  changes jsonb, applied_by text, created_at timestamptz, document_version integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH ok AS (
    SELECT pp.id, pp.organization_id FROM public.proposals pp
     WHERE pp.id = p_proposal AND public.is_active_member((SELECT auth.uid()), pp.organization_id)
  )
  SELECT m.id, 'chat', coalesce(nullif(u.full_name, ''), u.email, 'Former member'), m.content, r.state, v.number, v.totals,
         CASE WHEN jsonb_typeof(v.diff) = 'array' THEN v.diff ELSE '[]'::jsonb END,
         coalesce(nullif(vb.full_name, ''), vb.email), m.created_at, NULL::integer
    FROM ok
    JOIN public.proposal_messages m ON m.proposal_id = ok.id AND m.role = 'user'
    LEFT JOIN public.profiles u ON u.id = m.created_by
    LEFT JOIN LATERAL (SELECT x.state, x.version_id FROM public.proposal_messages x WHERE x.reply_to = m.id ORDER BY x.created_at LIMIT 1) r ON true
    LEFT JOIN public.proposal_versions v ON v.id = r.version_id
    LEFT JOIN public.profiles vb ON vb.id = v.created_by
  UNION ALL
  SELECT p.id, 'document', coalesce(nullif(u.full_name, ''), u.email, p.user_name, 'Former member'), p.prompt,
         CASE WHEN p.failed THEN 'failed' WHEN d.id IS NOT NULL THEN 'applied' END, NULL, NULL, '[]'::jsonb, NULL, p.created_at, d.version
    FROM ok
    JOIN public.ai_prompts p ON p.proposal_id = ok.id AND p.surface = 'document'
    LEFT JOIN public.profiles u ON u.id = p.user_id
    LEFT JOIN public.proposal_renders d ON d.id = p.render_id
  UNION ALL
  SELECT a.id, 'dashboard', coalesce(nullif(u.full_name, ''), u.email, p.user_name, 'Former member'), NULL, 'applied', NULL, NULL,
         to_jsonb(a.changes), NULL, a.decided_at, NULL
    FROM ok
    JOIN public.ai_actions a ON a.proposal_id = ok.id AND a.state = 'done' AND cardinality(a.changes) > 0
    JOIN public.ai_prompts p ON p.id = a.prompt_id AND p.organization_id = ok.organization_id
    LEFT JOIN public.profiles u ON u.id = p.user_id
  ORDER BY 10 DESC
  LIMIT 200
$$;
REVOKE ALL ON FUNCTION public.proposal_ai_history(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.proposal_ai_history(uuid) TO authenticated;
