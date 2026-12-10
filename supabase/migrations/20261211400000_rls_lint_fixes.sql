-- Supabase linter fixes. Same access as before; only the policy shapes change.

-- Server-only tables. The service role skips RLS, so "Service role only" policies did nothing;
-- an explicit deny for app users says what's meant and clears the no-policy lint.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['auth_rate_limits', 'security_audit_log', 'stripe_webhook_events'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Service role only" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "No client access; the stripe-webhook function uses the service role" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "No client access" ON public.%I', t);
    EXECUTE format('CREATE POLICY "No client access" ON public.%I AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)', t);
  END LOOP;
END $$;

-- auth.jwt() wrapped on its own so it's evaluated once per query, not per row.
DROP POLICY IF EXISTS "Users can view invite tokens" ON public.invite_tokens;
CREATE POLICY "Users can view invite tokens" ON public.invite_tokens FOR SELECT TO authenticated
  USING (email = ((SELECT auth.jwt()) ->> 'email') OR public.is_active_member((SELECT auth.uid()), organization_id));

DROP POLICY IF EXISTS "Users can view organizations" ON public.organizations;
CREATE POLICY "Users can view organizations" ON public.organizations FOR SELECT TO authenticated
  USING (
    public.is_active_member((SELECT auth.uid()), id)
    OR EXISTS (
      SELECT 1 FROM public.invite_tokens it
      WHERE it.organization_id = organizations.id AND it.email = ((SELECT auth.jwt()) ->> 'email')
    )
  );

-- One SELECT policy per table: admins are members, so the member policy already covers their reads.
DO $$
DECLARE t text;
  admin_check text := 'public.has_org_role((SELECT auth.uid()), organization_id, ARRAY[''Owner''::text, ''Admin''::text])';
BEGIN
  FOREACH t IN ARRAY ARRAY['knowledge_articles', 'knowledge_files', 'knowledge_pages', 'knowledge_sections', 'proposal_kits', 'proposal_kit_samples'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Admins can manage %1$s" ON public.%1$I', t);
    EXECUTE format('DROP POLICY IF EXISTS "Admin can manage proposal kits" ON public.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS "Admin can manage proposal kit samples" ON public.%I', t);
    EXECUTE format('CREATE POLICY "Admins can add %1$s" ON public.%1$I FOR INSERT TO authenticated WITH CHECK (%2$s)', t, admin_check);
    EXECUTE format('CREATE POLICY "Admins can change %1$s" ON public.%1$I FOR UPDATE TO authenticated USING (%2$s) WITH CHECK (%2$s)', t, admin_check);
    EXECUTE format('CREATE POLICY "Admins can delete %1$s" ON public.%1$I FOR DELETE TO authenticated USING (%2$s)', t, admin_check);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Owners and admins view AI prompts" ON public.ai_prompts;
DROP POLICY IF EXISTS "Members view document prompts" ON public.ai_prompts;
CREATE POLICY "View AI prompts" ON public.ai_prompts FOR SELECT TO authenticated
  USING (
    public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner', 'Admin'])
    OR (surface = 'document' AND proposal_id IS NOT NULL AND public.is_active_member((SELECT auth.uid()), organization_id))
  );
