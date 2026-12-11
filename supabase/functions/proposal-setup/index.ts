/**
 * Proposal setup assistant: one Claude turn over the org's proposal kit, with propose-only action tools.
 * Streams NDJSON so the page can show what is being written: {type:'tool',name}, {type:'input'|'text',text}, then {type:'done',turn} or {type:'error'}.
 * The loop is ../_shared/ask/run.ts; tools and prompt in ../_shared/proposal-setup (tested in src/test/proposal-setup).
 *
 * Required Supabase Secrets: ANTHROPIC_API_KEY
 */
//@ts-ignore
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { aiLimit } from '../_shared/ai/limits.ts';
//@ts-ignore
import { encodeBase64 } from 'https://deno.land/std@0.224.0/encoding/base64.ts';
//@ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
//@ts-ignore
import Anthropic from 'npm:@anthropic-ai/sdk@0.71.2';
import { runAsk, type AskDeps } from '../_shared/ask/run.ts';
import { logFailed, logPrompt, logTurn } from '../_shared/ask/activity.ts';
import { SETUP_CONFIG } from '../_shared/proposal-setup/tools.ts';
import { MAX_SAMPLES, MAX_SAMPLE_BYTES, attachSamples } from '../_shared/proposal-setup/prompt.ts';
import { costUsd } from '../_shared/proposal-engine/generate.ts';
import type { Usage } from '../_shared/bid/ingest.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const HISTORY = 20;
// Drafted rules come back as history, so a turn can be long.
const MAX_MESSAGE = 20000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUCKET = 'proposal-kit-samples';

// deno-lint-ignore no-explicit-any
type Client = any;

function readTools(db: Client, org: string) {
  return async (name: string) => {
    if (name === 'read_kit') {
      const { data, error } = await db.from('proposal_kits').select('rules_md, locked_blocks, terms, updated_at').eq('organization_id', org).maybeSingle();
      if (error) throw new Error(error.message);
      return data ?? { rules_md: '', locked_blocks: {}, terms: {}, note: 'Nothing saved yet.' };
    }
    if (name === 'list_samples') {
      const { data, error } = await db.from('proposal_kit_samples').select('id, filename, created_at').eq('organization_id', org).order('created_at');
      if (error) throw new Error(error.message);
      return data ?? [];
    }
    throw new Error(`Unknown tool: ${name}`);
  };
}

// The page sends every sample on file each turn; the last is cached, so resending is cheap.
async function loadSamples(db: Client, org: string, ids: string[]) {
  const notes: string[] = [];
  if (!ids.length) return { samples: [], notes };
  const { data, error } = await db.from('proposal_kit_samples').select('id, storage_path, filename, mime')
    .eq('organization_id', org).in('id', ids);
  if (error) throw new Error(error.message);
  const found = (data ?? []) as { id: string; storage_path: string; filename: string; mime: string }[];
  const missing = ids.filter((id) => !found.some((f) => f.id === id)).length;
  if (missing) notes.push(`${missing} uploaded sample(s) could not be found; tell the dealer to upload again.`);
  const samples = [];
  for (const f of found) {
    if (f.mime !== 'application/pdf') { notes.push(`${f.filename} is not a PDF and was not read.`); continue; }
    const { data: blob, error: e } = await db.storage.from(BUCKET).download(f.storage_path);
    if (e || !blob) { notes.push(`${f.filename} could not be read.`); continue; }
    if (blob.size > MAX_SAMPLE_BYTES) { notes.push(`${f.filename} is over 10 MB and was not read.`); continue; }
    samples.push({ filename: f.filename, base64: encodeBase64(new Uint8Array(await blob.arrayBuffer())) });
  }
  return { samples, notes };
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const usage: Usage[] = [];
  let org: string | undefined;
  let admin: Client;
  let promptId: string | null = null;
  let userId: string | undefined;
  let supabase: Client;
  let message: string;
  let sampleIds: string[];
  let history: { role: 'user' | 'assistant'; content: string }[];
  const logUsage = async () => {
    if (!usage.length || !org) return;
    const { error } = await admin.from('proposal_ai_usage').insert(usage.map((u) => ({
      organization_id: org, call: u.call, model: u.model, input_tokens: u.inputTokens, output_tokens: u.outputTokens, cost_usd: u.costUsd, user_id: userId ?? null,
    })));
    if (error) console.error('[proposal-setup] usage not recorded', error.message);
  };

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Missing authorization header' }, 401);
    //@ts-ignore
    supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return json({ error: 'Unauthorized' }, 401);
    userId = user.id;

    const body = await req.json().catch(() => null) as { organizationId?: unknown; history?: unknown; message?: unknown; sampleIds?: unknown } | null;
    const orgId = body?.organizationId;
    if (typeof orgId !== 'string' || !UUID.test(orgId)) return json({ error: 'organizationId is required' }, 400);
    const text = body?.message;
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_MESSAGE) {
      return json({ error: `message must be 1 to ${MAX_MESSAGE} characters` }, 400);
    }
    message = text;
    sampleIds = (Array.isArray(body?.sampleIds) ? body!.sampleIds : []).filter((s): s is string => typeof s === 'string').slice(0, MAX_SAMPLES);
    history = (Array.isArray(body?.history) ? body!.history as { role?: unknown; content?: unknown }[] : [])
      .filter((h) => (h?.role === 'user' || h?.role === 'assistant') && typeof h.content === 'string' && h.content && h.content.length <= MAX_MESSAGE)
      .slice(-HISTORY) as { role: 'user' | 'assistant'; content: string }[];
    while (history[0]?.role === 'assistant') history.shift();

    const { data: member } = await supabase.from('memberships').select('organization_id, role')
      .eq('user_id', user.id).eq('organization_id', orgId).eq('status', 'Active').maybeSingle();
    if (!member) return json({ error: 'You are not a member of this organization.' }, 403);
    // Matches proposal_kits RLS: only owners and admins change the style.
    if (!['Owner', 'Admin'].includes(member.role)) return json({ error: 'Only owners and admins can change the proposal style.' }, 403);
    org = member.organization_id as string;
    //@ts-ignore
    admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const limited = await aiLimit(admin, org, user.id);
    if (limited) return json({ error: limited }, 429);
    promptId = await logPrompt(admin, { org, userId: user.id, surface: 'proposal_style', prompt: message.trim() });
  } catch (error) {
    console.error('[proposal-setup]', error);
    return json({ error: 'The assistant could not answer just now. Try again.' }, 502);
  }

  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const enc = new TextEncoder();
  // A closed tab must not fail the turn: it still finishes and is logged.
  const emit = (e: unknown) => writer.write(enc.encode(`${JSON.stringify(e)}\n`)).catch(() => {});

  const work = (async () => {
    try {
      const { samples, notes } = await loadSamples(supabase, org!, sampleIds);
      // History may hold a reply that said the samples couldn't be read; this says what is attached now.
      if (samples.length) notes.push(`Attached and readable this turn: ${samples.map((x) => x.filename).join(', ')}. Earlier replies that said otherwise are out of date.`);
      const { history: withDocs, message: content } = attachSamples(history, message.trim(), samples, notes);
      //@ts-ignore
      const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
      const deps: AskDeps = {
        runReadTool: readTools(supabase, org!),
        callModel: async (r) => {
          const stream = anthropic.messages.stream({ model: SETUP_CONFIG.model, max_tokens: 8000, system: r.system, messages: r.messages, tools: r.tools });
          for await (const ev of stream) {
            if (ev.type === 'content_block_start' && ev.content_block.type === 'tool_use') emit({ type: 'tool', name: ev.content_block.name });
            else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') emit({ type: 'text', text: ev.delta.text });
            else if (ev.type === 'content_block_delta' && ev.delta.type === 'input_json_delta') emit({ type: 'input', text: ev.delta.partial_json });
          }
          const msg = await stream.finalMessage();
          usage.push({ call: SETUP_CONFIG.call, model: SETUP_CONFIG.model, inputTokens: msg.usage.input_tokens, outputTokens: msg.usage.output_tokens, costUsd: costUsd(SETUP_CONFIG.model, msg.usage) });
          return { content: msg.content, usage: msg.usage, stop_reason: msg.stop_reason };
        },
      };
      const turn = await logTurn(admin, promptId, await runAsk(withDocs, content, deps, SETUP_CONFIG));
      await logUsage();
      await emit({ type: 'done', turn });
    } catch (error) {
      console.error('[proposal-setup]', error);
      await Promise.all([logUsage(), logFailed(admin, promptId)]).catch(() => {});
      await emit({ type: 'error', error: 'The assistant could not answer just now. Try again.' });
    } finally {
      await writer.close().catch(() => {});
    }
  })();
  // Without this the runtime may stop the worker once a reloaded tab drops the stream.
  //@ts-ignore EdgeRuntime is a Supabase global
  globalThis.EdgeRuntime?.waitUntil?.(work);

  return new Response(readable, { headers: { ...corsHeaders, 'Content-Type': 'application/x-ndjson' } });
});
