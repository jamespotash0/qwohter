/**
 * Proposal Engine Edge Function
 *
 * Writes or updates a proposal's document from its saved data, the org's kit and Claude.
 * All logic lives in ../_shared/proposal-engine (tested in src/test/proposal-engine); this file is IO only.
 *
 * Required Supabase Secrets: ANTHROPIC_API_KEY
 */
//@ts-ignore
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
//@ts-ignore
import { encodeBase64 } from 'https://deno.land/std@0.224.0/encoding/base64.ts';
//@ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
//@ts-ignore
import Anthropic from 'npm:@anthropic-ai/sdk@0.71.2';
import { generate } from '../_shared/proposal-engine/generate.ts';
import type { EngineDeps, EngineRequest, ModelCall, OrgRow, ProposalRow } from '../_shared/proposal-engine/types.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const SAMPLES_BUCKET = 'proposal-kit-samples';

// deno-lint-ignore no-explicit-any
type Client = any;

// `supabase` acts as the caller (RLS applies) for every read; `admin` (service role) only writes versions and
// usage, after the caller's access was established with their own client. Members cannot insert these rows.
function makeDeps(supabase: Client, admin: Client, userId: string, anthropic: Anthropic,
  preloaded: { row: ProposalRow; orgId: string; org: OrgRow }): EngineDeps {
  return {
    loadProposal: async () => preloaded,

    async loadKit(orgId) {
      const { data: kit } = await supabase.from('proposal_kits').select('rules_md, locked_blocks').eq('organization_id', orgId).maybeSingle();
      if (!kit) return null;
      const { data: files } = await supabase.from('proposal_kit_samples').select('storage_path, filename, mime').eq('organization_id', orgId).order('created_at');
      const samples = [];
      for (const f of files ?? []) {
        const { data: blob, error } = await supabase.storage.from(SAMPLES_BUCKET).download(f.storage_path);
        if (error || !blob) throw new Error(`Could not read sample ${f.filename}`);
        samples.push(f.mime === 'application/pdf'
          ? { title: f.filename, pdfBase64: encodeBase64(new Uint8Array(await blob.arrayBuffer())) }
          : { title: f.filename, text: await blob.text() });
      }
      return { rulesMd: kit.rules_md, locked: kit.locked_blocks ?? {}, samples };
    },

    async latestVersion(proposalId) {
      const { data } = await supabase.from('proposal_versions').select('version, template_html, view_snapshot, locked_overrides')
        .eq('proposal_id', proposalId).order('version', { ascending: false }).limit(1).maybeSingle();
      return data ? { version: data.version, template: data.template_html, view: data.view_snapshot, lockedOverrides: data.locked_overrides ?? {} } : null;
    },

    async monthSpend(orgId) {
      const month = new Date();
      month.setUTCDate(1);
      month.setUTCHours(0, 0, 0, 0);
      const [{ data: spend }, { count }] = await Promise.all([
        supabase.from('proposal_ai_spend_monthly').select('cost_usd').eq('organization_id', orgId).eq('month', month.toISOString()).maybeSingle(),
        supabase.from('memberships').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('status', 'Active'),
      ]);
      return { usd: Number(spend?.cost_usd ?? 0), seats: count ?? 1 };
    },

    async callModel(call: ModelCall) {
      // Not streamed: the stream helper's per-event work exceeded the edge runtime's CPU limit on large drafts.
      // 20000 is under the SDK's non-streaming ceiling and about twice the largest draft measured.
      const msg = await anthropic.messages.create({
        model: call.model,
        max_tokens: 20000,
        system: call.system,
        messages: call.messages,
        output_config: { effort: 'medium', ...(call.jsonSchema ? { format: { type: 'json_schema', schema: call.jsonSchema } } : {}) },
      });
      // deno-lint-ignore no-explicit-any
      const text = msg.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
      return { text, usage: msg.usage, stopReason: msg.stop_reason };
    },

    async saveVersion(v) {
      const { error } = await admin.from('proposal_versions').insert({
        organization_id: v.orgId, proposal_id: v.proposalId, version: v.version,
        template_html: v.template, view_snapshot: v.view, source: v.source, instruction: v.instruction ?? null,
        model: v.model ?? null, input_tokens: v.inputTokens, output_tokens: v.outputTokens, cost_usd: v.costUsd,
        locked_overrides: v.lockedOverrides, created_by: userId,
      });
      if (error?.code === '23505') return 'conflict';
      if (error) throw new Error(`Could not save the version: ${error.message}`);
      return 'ok';
    },

    async recordUsage(u) {
      const { error } = await admin.from('proposal_ai_usage').insert({
        organization_id: u.orgId, proposal_id: u.proposalId, model: u.model,
        input_tokens: u.inputTokens, output_tokens: u.outputTokens, cost_usd: u.costUsd,
      });
      // Losing a usage row under-counts the budget but must not lose the user's proposal.
      if (error) console.error('[proposal-engine] usage not recorded', error.message);
    },
  };
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Missing authorization header' }, 401);

    //@ts-ignore
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return json({ error: 'Unauthorized' }, 401);

    const body = (await req.json()) as EngineRequest;
    if (!body?.proposalId) return json({ error: 'proposalId is required' }, 400);

    // The user's own client: RLS decides whether they can see this proposal at all.
    const { data: proposal } = await supabase.from('proposals').select('proposal_number, form_data, organization_id')
      .eq('id', body.proposalId).maybeSingle();
    if (!proposal) return json({ error: 'Proposal not found.' }, 404);

    const { data: org } = await supabase.from('organizations')
      .select('name, phone_number, fax_number, company_address, website, logo_data, proposal_engine_enabled')
      .eq('id', proposal.organization_id).single();
    if (!org?.proposal_engine_enabled) return json({ error: 'The proposal engine is not enabled for this organization.' }, 403);

    //@ts-ignore
    const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
    //@ts-ignore
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const deps = makeDeps(supabase, admin, user.id, anthropic, {
      row: { proposal_number: proposal.proposal_number ?? '', form_data: proposal.form_data ?? {} },
      orgId: proposal.organization_id,
      org,
    });

    const { status, ...result } = await generate({
      proposalId: body.proposalId, instruction: body.instruction?.trim() || undefined,
      selectionBlockId: body.selectionBlockId, redraft: body.redraft === true,
    }, deps);
    return json(result, status);
  } catch (error) {
    console.error('[proposal-engine]', error);
    return json({ error: error instanceof Error ? error.message : 'Unknown error' }, 502);
  }
});
