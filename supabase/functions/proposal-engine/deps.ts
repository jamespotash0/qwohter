// The proposal engine's database, storage and model calls.
//@ts-ignore
import type Anthropic from 'npm:@anthropic-ai/sdk@0.71.2';
import { logDocument, logFailed, logPrompt } from '../_shared/ask/activity.ts';
import { bidLocked } from '../_shared/bid/lock.ts';
import { LOGO_BUCKET, type Logo, NO_LOGO, logoFrom, toBase64 } from '../_shared/proposal-engine/logo.ts';
import { quoteDocument, quoteRequestError } from '../_shared/proposal-engine/quote-load.ts';
import type { EngineDeps, EngineRequest, ModelCall } from '../_shared/proposal-engine/types.ts';
import { buildView } from '../_shared/proposal-engine/view.ts';

/** The platform cuts a request off at 150 s; ours ends by 140, with the last 15 kept for saving. */
export const REQUEST_MS = 140_000;
const SAVE_MS = 15_000;
const SAMPLES_BUCKET = 'proposal-kit-samples';

// deno-lint-ignore no-explicit-any
type Client = any;

/** A failed read must stop here: read as "nothing there", it would pay for a new draft over an existing document. */
// deno-lint-ignore no-explicit-any
async function read(what: string, query: PromiseLike<{ data: any; error: { message: string } | null }>) {
  const { data, error } = await query;
  if (error) throw new Error(`Could not load ${what}: ${error.message}`);
  return data;
}

async function loadLogo(supabase: Client, orgId: string, logoData: unknown): Promise<Logo> {
  const path = (logoData as { logo_url?: unknown } | null)?.logo_url;
  // Only this company's folder, even for someone who belongs to two companies.
  if (typeof path !== 'string' || !path.startsWith(`${orgId}/`) || path.includes('..')) return NO_LOGO;
  const { data, error } = await supabase.storage.from(LOGO_BUCKET).download(path);
  if (error || !data) {
    // A logo that can't be read never blocks a proposal.
    console.error('[proposal-engine] logo not read', error?.message);
    return NO_LOGO;
  }
  return logoFrom(new Uint8Array(await data.arrayBuffer()));
}

// `supabase` acts as the caller (RLS applies) for every read; `admin` (service role) only writes versions, usage and
// the activity log, after the caller's access was established with their own client. Members cannot insert these rows.
export function makeDeps(supabase: Client, admin: Client, userId: string, anthropic: Anthropic, req: EngineRequest, startedAt: number): EngineDeps {
  return {
    async loadProposal(id) {
      const proposal = await read('the proposal', supabase.from('proposals')
        .select('id, organization_id, flow, status, current_version_id, proposal_number, form_data, project_name, job_location, due_date, client_name, client_company, created_by, contact_id')
        .eq('id', id).maybeSingle());
      if (!proposal) return null;
      const orgId = proposal.organization_id;
      const quote = proposal.flow === 'quote';
      const refused = quote ? quoteRequestError(req, new Date()) : null;
      if (refused) return refused;

      const orgRow = await read('the company', supabase.from('organizations')
        .select('name, phone_number, fax_number, company_address, website, logo_data, proposal_engine_enabled').eq('id', orgId).single());
      if (!quote && !orgRow.proposal_engine_enabled) return { status: 403, error: 'The proposal engine is not enabled for this organization.' };
      const logo = await loadLogo(supabase, orgId, orgRow.logo_data);
      const org = { ...orgRow, logo_data: logo.ref };
      if (!quote) {
        return { orgId, logo: logo.data, view: buildView({ proposal_number: proposal.proposal_number ?? '', form_data: proposal.form_data ?? {} }, org) };
      }

      const [locked, version, variation, kit, creator, contact] = await Promise.all([
        bidLocked(supabase, proposal),
        // proposal_id too: current_version_id alone could be pointed at another proposal's version.
        proposal.current_version_id ? read('the priced version', supabase.from('proposal_versions').select('id, number, snapshot, ops, totals')
          .eq('id', proposal.current_version_id).eq('proposal_id', id).maybeSingle()) : null,
        read('the variation', supabase.from('proposal_variations').select('id').eq('id', req.variationId).eq('proposal_id', id).neq('status', 'archived').maybeSingle()),
        read('the proposal kit', supabase.from('proposal_kits').select('terms').eq('organization_id', orgId).maybeSingle()),
        // Header extras: a row the caller can't see leaves its slot empty rather than stop the document.
        proposal.created_by ? supabase.from('profiles').select('full_name, email').eq('id', proposal.created_by).maybeSingle().then((r) => r.data) : null,
        proposal.contact_id ? supabase.from('contacts').select('addresses').eq('id', proposal.contact_id).maybeSingle().then((r) => r.data) : null,
      ]);
      const row = { ...proposal, contact_name: creator?.full_name, contact_email: creator?.email, client_address: contact?.addresses?.find((a: string) => a?.trim()) };
      return quoteDocument({ row, orgId, org, logo: logo.data, version, hasVariation: !!variation, locked, terms: kit?.terms ?? {}, req });
    },

    async loadKit(orgId) {
      const kit = await read('the proposal kit', supabase.from('proposal_kits').select('rules_md, locked_blocks').eq('organization_id', orgId).maybeSingle());
      return kit && { rulesMd: kit.rules_md, locked: kit.locked_blocks ?? {} };
    },

    async loadSamples(orgId) {
      const files = await read('the samples', supabase.from('proposal_kit_samples').select('storage_path, filename, mime').eq('organization_id', orgId).order('created_at'));
      const samples = [];
      for (const f of files ?? []) {
        const { data: blob, error } = await supabase.storage.from(SAMPLES_BUCKET).download(f.storage_path);
        if (error || !blob) throw new Error(`Could not read sample ${f.filename}`);
        samples.push(f.mime === 'application/pdf'
          ? { title: f.filename, pdfBase64: toBase64(new Uint8Array(await blob.arrayBuffer())) }
          : { title: f.filename, text: await blob.text() });
      }
      return samples;
    },

    async latestVersion(proposalId, variationId) {
      const renders = () => supabase.from('proposal_renders')
        .select('id, version, template_html, view_snapshot, locked_overrides, terms_overrides, variation_id, proposal_version_id').eq('proposal_id', proposalId);
      // deno-lint-ignore no-explicit-any
      const newest = (q: any) => read('the latest document', q.order('version', { ascending: false }).limit(1).maybeSingle());
      const any = await newest(renders());
      // Nothing newer than `any`: a save in between must make our number conflict, not slip under it.
      const own = variationId && any && any.variation_id !== variationId ? await newest(renders().eq('variation_id', variationId).lte('version', any.version)) : null;
      const row = own ?? any;
      if (!row) return { latest: null, nextVersion: 1 };
      const { locked, ...view } = row.view_snapshot;
      return {
        nextVersion: any.version + 1,
        latest: {
          renderId: row.id, version: row.version, template: row.template_html, view, locked, lockedOverrides: row.locked_overrides ?? {}, termsOverrides: row.terms_overrides ?? {},
          variationId: row.variation_id, proposalVersionId: row.proposal_version_id,
        },
      };
    },

    async loadRender(proposalId, renderId) {
      const row = await read('the earlier document', supabase.from('proposal_renders')
        .select('template_html, variation_id').eq('proposal_id', proposalId).eq('id', renderId).maybeSingle());
      return row ? { template: row.template_html, variationId: row.variation_id } : null;
    },

    async currentVersionId(proposalId) {
      // Unknown counts as "not current": the app just asks again, which is free.
      const { data } = await supabase.from('proposals').select('current_version_id').eq('id', proposalId).maybeSingle();
      return data?.current_version_id ?? null;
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

    timeLeft: () => startedAt + REQUEST_MS - SAVE_MS - Date.now(),

    async callModel(call: ModelCall, timeoutMs: number) {
      // One clock for the call and the SDK's own retries.
      const signal = AbortSignal.timeout(timeoutMs);
      // Not streamed: the stream helper's per-event work exceeded the edge runtime's CPU limit on large drafts.
      // 20000 is under the SDK's non-streaming ceiling and about twice the largest draft measured.
      const request = anthropic.messages.create({
        model: call.model,
        max_tokens: call.maxTokens ?? 20000,
        system: call.system,
        messages: call.messages,
        output_config: { effort: 'medium', ...(call.jsonSchema ? { format: { type: 'json_schema', schema: call.jsonSchema } } : {}) },
      }, { signal });
      let msg;
      try { msg = await request; } catch (e) {
        if (signal.aborted) return { text: '', usage: { input_tokens: 0, output_tokens: 0 }, stopReason: 'timeout' };
        throw e;
      }
      // deno-lint-ignore no-explicit-any
      const text = msg.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
      return { text, usage: msg.usage, stopReason: msg.stop_reason };
    },

    async saveVersion(v) {
      const { data, error } = await admin.from('proposal_renders').insert({
        organization_id: v.orgId, proposal_id: v.proposalId, version: v.version,
        template_html: v.template, view_snapshot: v.locked ? { ...v.view, locked: v.locked } : v.view, source: v.source, instruction: v.instruction ?? null,
        model: v.model ?? null, input_tokens: v.inputTokens, output_tokens: v.outputTokens, cost_usd: v.costUsd,
        locked_overrides: v.lockedOverrides, terms_overrides: v.termsOverrides ?? {}, created_by: userId,
        variation_id: v.variationId ?? null, proposal_version_id: v.proposalVersionId ?? null,
      }).select('id').single();
      if (error?.code === '23505') return 'conflict';
      if (error) throw new Error(`Could not save the version: ${error.message}`);
      return { id: data.id };
    },

    async recordUsage(u) {
      const { error } = await admin.from('proposal_ai_usage').insert({
        organization_id: u.orgId, proposal_id: u.proposalId, call: 'document', user_id: userId, model: u.model,
        input_tokens: u.inputTokens, output_tokens: u.outputTokens, cost_usd: u.costUsd,
      });
      // Losing a usage row under-counts the budget but must not lose the user's proposal.
      if (error) console.error('[proposal-engine] usage not recorded', error.message);
    },

    logPrompt: (orgId, prompt) => logPrompt(admin, { org: orgId, userId, surface: 'document', proposalId: req.proposalId, variationId: req.variationId, prompt }),
    logDocument: (promptId, renderId, reply, remember) => logDocument(admin, promptId, renderId, reply, remember),
    logFailed: (promptId) => logFailed(admin, promptId),
  };
}
