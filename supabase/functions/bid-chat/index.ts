/**
 * Bid chat edge function: a pricing chat turn, and Apply / reject of a proposed change.
 * Logic lives in ../_shared/bid (tested in src/test/bid); this file is IO only.
 *
 * Required Supabase Secrets: ANTHROPIC_API_KEY
 */
//@ts-ignore
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { aiLimit } from '../_shared/ai/limits.ts';
//@ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
//@ts-ignore
import Anthropic from 'npm:@anthropic-ai/sdk@0.71.2';
import { runChatTurn, type HistoryRow } from '../_shared/bid/chat.ts';
import { LOCKED, bidLocked } from '../_shared/bid/lock.ts';
import { diffVersions } from '../_shared/bid/math.ts';
import { validateOps } from '../_shared/bid/ops.ts';
import { price, samePriced } from '../_shared/bid/pricing.ts';
import { snapshotFrom } from '../_shared/bid/snapshot.ts';
import { changedVariations } from '../_shared/bid/variation.ts';
import type { Priced, PricingOp, Snapshot } from '../_shared/bid/types.ts';
import type { ModelCall } from '../_shared/proposal-engine/types.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const DONE = 'This change was already applied or rejected.';
const STALE = 'Things changed since this suggestion — ask again.';
const HISTORY = 20;
const MAX_TEXT = 4000;

// deno-lint-ignore no-explicit-any
type Client = any;
type Bid = { id: string; organization_id: string; status: string; current_version_id: string | null; proposal_number: string | null };
type VersionRow = { id: string; number: number; snapshot: Snapshot; ops: PricingOp[]; totals: Priced };

// Lines and the current version, read under the caller's RLS.
async function load(supabase: Client, bid: Bid) {
  const [vars, lines, current] = await Promise.all([
    supabase.from('proposal_variations').select('id, name, sort, status').eq('proposal_id', bid.id),
    supabase.from('proposal_lines').select('*').eq('proposal_id', bid.id).is('removed_at', null),
    bid.current_version_id
      ? supabase.from('proposal_versions').select('id, number, snapshot, ops, totals').eq('id', bid.current_version_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  for (const r of [vars, lines, current]) if (r.error) throw new Error(`Could not load the bid: ${r.error.message}`);
  return {
    snapshot: snapshotFrom(vars.data ?? [], lines.data ?? []), current: current.data as VersionRow | null,
    archived: (vars.data ?? []).filter((v: { status: string }) => v.status === 'archived').map((v: { id: string }) => v.id) as string[],
  };
}

async function message(supabase: Client, admin: Client, bid: Bid, userId: string, text: string, variationId: string | undefined) {
  const { snapshot, current, archived } = await load(supabase, bid);
  if (variationId && (archived.includes(variationId) || !snapshot.variations.some(v => v.id === variationId))) return json({ error: 'Unknown variation.' }, 400);
  const ops = current?.ops ?? [];
  const [{ data: recent, error: histError }, { data: packs }] = await Promise.all([
    supabase.from('proposal_messages').select('role, content, variationId:variation_id, totals:proposed_totals').eq('proposal_id', bid.id).in('role', ['user', 'assistant'])
      .order('created_at', { ascending: false }).limit(HISTORY),
    supabase.from('product_type_packs').select('key, name, labor_methods'),
  ]);
  if (histError) throw new Error(`Could not load the chat: ${histError.message}`);
  const history = (recent ?? []).reverse() as HistoryRow[];
  // The model's turns must follow a user turn.
  while (history[0]?.role === 'assistant') history.shift();

  const org = bid.organization_id;
  const limited = await aiLimit(admin, org, userId);
  if (limited) return json({ error: limited }, 429);
  const { data: saved, error } = await admin.from('proposal_messages')
    .insert({ organization_id: org, proposal_id: bid.id, role: 'user', content: text, variation_id: variationId ?? null, created_by: userId }).select('id').single();
  if (error) throw new Error(`Could not save the message: ${error.message}`);

  try {
    //@ts-ignore
    const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
    const turn = await runChatTurn(
      { snapshot, variationId, archived, number: bid.proposal_number ?? undefined, ops, priced: price(snapshot, ops), history, message: text, packs: packs ?? [] },
      { callModel: (call: ModelCall) => callModel(anthropic, call) },
    );
    const { error: usageError } = await admin.from('proposal_ai_usage').insert(turn.usage.map(u => ({
      organization_id: org, proposal_id: bid.id, call: u.call, model: u.model, user_id: userId,
      input_tokens: u.inputTokens, output_tokens: u.outputTokens, cost_usd: u.costUsd,
    })));
    if (usageError) console.error('[bid-chat] usage not recorded', usageError.message);

    if (turn.kind === 'wording') {
      // The document writer logs the request itself, so keeping it here would show it twice.
      const { error: dropError } = await admin.from('proposal_messages').delete().eq('id', saved.id);
      if (dropError) console.error('[bid-chat] wording request kept in the chat', dropError.message);
      return json({ wording: true });
    }

    const sum = (f: (u: typeof turn.usage[number]) => number) => turn.usage.reduce((a, u) => a + f(u), 0);
    const proposed = turn.kind === 'propose';
    const { data: reply, error: replyError } = await admin.from('proposal_messages').insert({
      organization_id: org, proposal_id: bid.id, role: 'assistant', content: turn.message, reply_to: saved.id,
      // With none on screen, the dealer named one; its figures are what the price card shows.
      variation_id: variationId ?? (proposed ? changedVariations(price(snapshot, ops), turn.priced)[0] : undefined) ?? null,
      proposed_ops: proposed ? turn.ops : null, then_wording: proposed ? turn.thenWording ?? null : null, state: proposed ? 'proposed' : null,
      base_version_id: proposed ? bid.current_version_id : null, proposed_totals: proposed ? turn.priced : null,
      model: turn.usage[0]?.model ?? null, input_tokens: sum(u => u.inputTokens), output_tokens: sum(u => u.outputTokens),
      cost_usd: sum(u => u.costUsd),
    }).select('*').single();
    if (replyError) throw new Error(`Could not save the reply: ${replyError.message}`);
    if (proposed) {
      // Only the newest suggestion can be applied.
      const { error: supersedeError } = await admin.from('proposal_messages').update({ state: 'rejected' })
        .eq('proposal_id', bid.id).eq('state', 'proposed').neq('id', reply.id);
      if (supersedeError) console.error('[bid-chat] older proposals not superseded', supersedeError.message);
    }
    return json({ message: reply });
  } catch (e) {
    // A user message with no reply would confuse the next turn's history; the dealer just resends.
    await admin.from('proposal_messages').delete().eq('id', saved.id);
    throw e;
  }
}

async function callModel(anthropic: Anthropic, call: ModelCall) {
  const msg = await anthropic.messages.create({
    model: call.model,
    max_tokens: 8000,
    system: call.system,
    messages: call.messages,
    output_config: { effort: 'medium', ...(call.jsonSchema ? { format: { type: 'json_schema', schema: call.jsonSchema } } : {}) },
  });
  // deno-lint-ignore no-explicit-any
  const text = msg.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
  return { text, usage: msg.usage, stopReason: msg.stop_reason };
}

async function insertVersion(admin: Client, row: Record<string, unknown>, bidId: string) {
  for (let attempt = 0; ; attempt++) {
    const { data: top } = await admin.from('proposal_versions').select('number').eq('proposal_id', bidId)
      .order('number', { ascending: false }).limit(1).maybeSingle();
    const { data, error } = await admin.from('proposal_versions').insert({ ...row, number: (top?.number ?? 0) + 1 }).select('*').single();
    // 23505: another Apply took this number at the same moment.
    if (error?.code === '23505' && attempt === 0) continue;
    if (error) throw new Error(`Could not save the version: ${error.message}`);
    return data;
  }
}

async function apply(supabase: Client, admin: Client, bid: Bid, userId: string, messageId: string) {
  const { data: msg } = await supabase.from('proposal_messages').select('id, proposed_ops, base_version_id, proposed_totals')
    .eq('id', messageId).eq('proposal_id', bid.id).eq('role', 'assistant').maybeSingle();
  if (!msg?.proposed_ops) return json({ error: 'Proposal not found.' }, 404);

  const { snapshot, current } = await load(supabase, bid);
  const ops = msg.proposed_ops as PricingOp[];
  // Lines can change between the proposal and Apply.
  const invalid = validateOps(ops, snapshot);
  if (invalid.length) return json({ error: `The lines changed since this proposal. ${invalid.join(' ')} Ask again.` }, 409);
  // Applied as shown or not at all: the version or the line costs moved since the suggestion.
  const priced = price(snapshot, ops);
  if (bid.current_version_id !== msg.base_version_id || !msg.proposed_totals || !samePriced(priced, msg.proposed_totals)) {
    return json({ error: STALE }, 409);
  }

  // Claim the message first so two Apply clicks can't both make a version.
  const { data: claimed } = await admin.from('proposal_messages').update({ state: 'applied' })
    .eq('id', msg.id).eq('state', 'proposed').select('id');
  if (!claimed?.length) return json({ error: DONE }, 409);

  try {
    const diff = current ? diffVersions({ snapshot: current.snapshot, ops: current.ops, priced: current.totals }, { snapshot, ops, priced }) : ['First version'];
    const version = await insertVersion(admin, {
      organization_id: bid.organization_id, proposal_id: bid.id, parent_id: current?.id ?? null,
      snapshot, ops, totals: priced, message_id: msg.id, diff, created_by: userId,
    }, bid.id);
    // Conditional on the version we priced against, so a concurrent Apply can't be overwritten.
    // total_value keeps legacy lists, exports and the dashboard on the applied price (highest quote, dollars).
    // On a won job it's the contract price, which only an approved change order moves (finish_change_order).
    const sells = priced.variations.map(v => v.sellCents);
    const base = admin.from('proposals')
      .update({ current_version_id: version.id, ...(bid.status === 'Won' ? {} : { total_value: sells.length ? Math.max(...sells) / 100 : null }) })
      .eq('id', bid.id);
    const { data: moved, error: bidError } = await (bid.current_version_id ? base.eq('current_version_id', bid.current_version_id) : base.is('current_version_id', null)).select('id');
    if (bidError || !moved?.length) {
      // Unreferenced, so the next Apply would number past it.
      await admin.from('proposal_versions').delete().eq('id', version.id);
      if (bidError) throw new Error(`Could not save the version: ${bidError.message}`);
      await admin.from('proposal_messages').update({ state: 'proposed' }).eq('id', msg.id);
      return json({ error: STALE }, 409);
    }
    // The version is live now; a missing link on the message only loses its "Applied as vN" label.
    const { error: linkError } = await admin.from('proposal_messages').update({ version_id: version.id }).eq('id', msg.id);
    if (linkError) console.error('[bid-chat] message not linked to version', linkError.message);
    return json({ version });
  } catch (e) {
    await admin.from('proposal_messages').update({ state: 'proposed' }).eq('id', msg.id);
    throw e;
  }
}

async function reject(admin: Client, bid: Bid, messageId: string) {
  const { data } = await admin.from('proposal_messages').update({ state: 'rejected' })
    .eq('id', messageId).eq('proposal_id', bid.id).eq('state', 'proposed').select('id');
  return data?.length ? json({ ok: true }) : json({ error: DONE }, 409);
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

    const body = await req.json() as { bidId?: string; action?: string; text?: unknown; variationId?: unknown; messageId?: string };
    if (!body?.bidId) return json({ error: 'bidId is required' }, 400);

    // RLS decides whether the caller can see the bid at all; writes then use the service role.
    const { data: bid } = await supabase.from('proposals').select('id, organization_id, status, current_version_id, proposal_number')
      .eq('id', body.bidId).eq('flow', 'quote').maybeSingle();
    if (!bid) return json({ error: 'Bid not found.' }, 404);
    //@ts-ignore
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    if (await bidLocked(admin, bid)) return json({ error: LOCKED }, 409);

    switch (body.action) {
      case 'message': {
        if (typeof body.text !== 'string' || body.text.length > MAX_TEXT) return json({ error: `text must be a string of at most ${MAX_TEXT} characters.` }, 400);
        const text = body.text.trim();
        if (!text) return json({ error: 'Type a message first.' }, 400);
        if (body.variationId !== undefined && typeof body.variationId !== 'string') return json({ error: 'Unknown variation.' }, 400);
        return await message(supabase, admin, bid, user.id, text, body.variationId);
      }
      case 'apply':
        if (!body.messageId) return json({ error: 'messageId is required' }, 400);
        return await apply(supabase, admin, bid, user.id, body.messageId);
      case 'reject':
        if (!body.messageId) return json({ error: 'messageId is required' }, 400);
        return await reject(admin, bid, body.messageId);
      default:
        return json({ error: 'action must be message, apply or reject' }, 400);
    }
  } catch (error) {
    console.error('[bid-chat]', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    if (message.includes(LOCKED)) return json({ error: LOCKED }, 409);
    return json({ error: message }, 502);
  }
});
