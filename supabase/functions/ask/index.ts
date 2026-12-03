/**
 * Dashboard assistant: one Claude turn with read tools (caller's RLS) and propose-only action tools.
 * Logic lives in ../_shared/ask (tested in src/test/ask); this file is IO only.
 *
 * Required Supabase Secrets: ANTHROPIC_API_KEY
 */
//@ts-ignore
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
//@ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
//@ts-ignore
import Anthropic from 'npm:@anthropic-ai/sdk@0.71.2';
import { runAsk, ASK_MODEL } from '../_shared/ask/run.ts';
import type { AskDeps } from '../_shared/ask/run.ts';
import { READ_NAMES } from '../_shared/ask/tools.ts';
import { bidTotals, cap, likePattern, shapeBid, shapeCompany, shapeContact, shapeOrder, shapeProject, shapeProposal, shapeWork } from '../_shared/ask/read.ts';
import { costUsd } from '../_shared/proposal-engine/generate.ts';
import type { Usage } from '../_shared/bid/ingest.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const HISTORY = 20;
const MAX_MESSAGE = 4000;
const DONE_ORDER = ['Complete', 'Cancelled'];

// deno-lint-ignore no-explicit-any
type Client = any;
type In = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const today = () => new Date().toISOString().slice(0, 10);
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v);
// deno-lint-ignore no-explicit-any
const rows = (r: { data: any; error: { message: string } | null }): In[] => {
  if (r.error) throw new Error(r.error.message);
  return r.data ?? [];
};

// Totals of each bid's current version, keyed by version id.
async function currentTotals(db: Client, bids: In[]) {
  const ids = bids.map((b) => b.current_version_id).filter(Boolean);
  const found = ids.length ? rows(await db.from('bid_versions').select('id, totals').in('id', ids)) : [];
  return new Map(found.map((v) => [v.id, v.totals]));
}

// "Late" rules (also stated in the docs): job = target completion date passed and the proposal not complete;
// order = requested delivery date passed and not Complete/Cancelled. Unacknowledged = a manufacturer PO placed
// with the portal and not yet acknowledged (vendor_po_progress.derived_status = 'Placed').
function readTools(db: Client, org: string) {
  const run: Record<string, (i: In) => Promise<unknown>> = {
    async search_records(i) {
      if (typeof i.query !== 'string' || !i.query.trim()) throw new Error('query is required');
      const p = likePattern(i.query);
      if (p === '%%') return { error: 'Say what to search for.' };
      const n = 8;
      const [bids, props, cons, cos] = await Promise.all([
        db.from('bids').select('id, name, bid_number, status, due_date').eq('organization_id', org)
          .or(`name.ilike.${p},bid_number.ilike.${p}`).limit(n),
        db.from('proposals').select('id, proposal_number, project_name, client_name, status, total_value').eq('organization_id', org)
          .or(`project_name.ilike.${p},client_name.ilike.${p},proposal_number.ilike.${p}`).limit(n),
        db.from('contacts').select('id, full_name, company_name, emails').eq('organization_id', org)
          .or(`full_name.ilike.${p},company_name.ilike.${p}`).limit(n),
        db.from('companies').select('id, name, company_type').eq('organization_id', org).ilike('name', p).limit(n),
      ]);
      const proposals = rows(props);
      // A project has no name of its own, so find projects through the matching proposals.
      const projects = proposals.length
        ? rows(await db.from('projects').select('id, workflow_status, completion_date, proposals(project_name, proposal_number, client_name)')
          .eq('organization_id', org).in('proposal_id', proposals.map((x) => x.id)).limit(n))
        : [];
      return cap([
        ...rows(bids).map((b) => ({ type: 'bid', ...shapeBid(b) })),
        ...proposals.map((x) => ({ type: 'proposal', ...shapeProposal(x) })),
        ...projects.map((x) => ({ type: 'project', ...shapeProject(x) })),
        ...rows(cons).map((x) => ({ type: 'contact', ...shapeContact(x) })),
        ...rows(cos).map((x) => ({ type: 'company', ...shapeCompany(x) })),
      ]);
    },

    async list_bids(i) {
      let q = db.from('bids').select('id, name, bid_number, status, due_date, current_version_id').eq('organization_id', org);
      if (typeof i.status === 'string') q = q.eq('status', i.status);
      if (isDate(i.due_before)) q = q.lt('due_date', i.due_before);
      const bids = cap(rows(await q.order('created_at', { ascending: false }).limit(25)));
      const totals = await currentTotals(db, bids);
      return bids.map((b) => shapeBid(b, totals.get(b.current_version_id) ?? null));
    },

    async get_bid(i) {
      const [bid] = rows(await db.from('bids').select('id, name, bid_number, status, due_date, current_version_id')
        .eq('organization_id', org).eq('id', String(i.id)).limit(1));
      if (!bid) return { error: 'Bid not found' };
      const [vars, lines, totals] = await Promise.all([
        db.from('bid_variations').select('id, name').eq('bid_id', bid.id),
        db.from('bid_lines').select('id, variation_id, description, quantity, unit').eq('bid_id', bid.id).is('removed_at', null).limit(25),
        currentTotals(db, [bid]),
      ]);
      // ponytail: first 25 lines only; add paging if a bid's full line list is ever asked for.
      const t = totals.get(bid.current_version_id) ?? null;
      return { ...shapeBid(bid, t), variations: rows(vars), lines: rows(lines), totals_by_variation: bidTotals(t) };
    },

    async list_jobs(i) {
      let q = db.from('projects').select('id, workflow_status, completion_date, proposals!inner(project_name, proposal_number, client_name, is_complete)')
        .eq('organization_id', org).eq('proposals.is_complete', false);
      if (i.late === true) q = q.lt('completion_date', today());
      return cap(rows(await q.order('completion_date', { ascending: true, nullsFirst: false }).limit(25))).map(shapeProject);
    },

    async list_orders(i) {
      let q = db.from('sales_orders').select('id, order_number, status, requested_delivery_date, project_id, projects(proposals(project_name))')
        .eq('organization_id', org).not('status', 'in', `(${DONE_ORDER.join(',')})`);
      if (i.late === true) q = q.lt('requested_delivery_date', today());
      if (i.unacknowledged === true) {
        const pos = rows(await db.from('vendor_po_progress').select('sales_order_id').eq('organization_id', org).eq('derived_status', 'Placed').limit(25)); // the view has no timestamp to order by
        const ids = [...new Set(pos.map((p) => p.sales_order_id))];
        if (!ids.length) return [];
        q = q.in('id', ids);
      }
      return cap(rows(await q.order('requested_delivery_date', { ascending: true, nullsFirst: false }).limit(25))).map(shapeOrder);
    },

    async get_schedule(i) {
      if (!isDate(i.from) || !isDate(i.to)) throw new Error('from and to must be ISO dates');
      return cap(rows(await db.from('work_order_schedule')
        .select('work_order_id, project_id, work_order_number, work_type, status, scheduled_start, scheduled_end, crew_name, subcontractor_name, site_name')
        .eq('organization_id', org).gte('scheduled_start', i.from).lte('scheduled_start', `${i.to.slice(0, 10)}T23:59:59`)
        .order('scheduled_start', { ascending: true }).limit(25))).map(shapeWork);
    },
  };
  return async (name: string, input: unknown) => {
    if (!READ_NAMES.has(name) || !run[name]) throw new Error(`Unknown tool: ${name}`);
    return run[name]((input ?? {}) as In);
  };
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const usage: Usage[] = [];
  let org: string | undefined;
  let admin: Client;
  const logUsage = async () => {
    if (!usage.length || !org) return;
    const { error } = await admin.from('proposal_ai_usage').insert(usage.map((u) => ({
      organization_id: org, call: u.call, model: u.model, input_tokens: u.inputTokens, output_tokens: u.outputTokens, cost_usd: u.costUsd,
    })));
    if (error) console.error('[ask] usage not recorded', error.message);
  };

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Missing authorization header' }, 401);

    //@ts-ignore
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return json({ error: 'Unauthorized' }, 401);

    const body = await req.json().catch(() => null) as { history?: unknown; message?: unknown } | null;
    const message = body?.message;
    if (typeof message !== 'string' || !message.trim() || message.length > MAX_MESSAGE) {
      return json({ error: `message must be 1 to ${MAX_MESSAGE} characters` }, 400);
    }
    const history = (Array.isArray(body?.history) ? body!.history as { role?: unknown; content?: unknown }[] : [])
      .filter((h) => (h?.role === 'user' || h?.role === 'assistant') && typeof h.content === 'string' && h.content && h.content.length <= MAX_MESSAGE)
      .slice(-HISTORY) as { role: 'user' | 'assistant'; content: string }[];
    // The model's turns must follow a user turn.
    while (history[0]?.role === 'assistant') history.shift();

    const { data: member } = await supabase.from('memberships').select('organization_id')
      .eq('user_id', user.id).eq('status', 'Active').limit(1).maybeSingle();
    if (!member?.organization_id) return json({ error: 'No active organization.' }, 403);
    org = member.organization_id as string;
    //@ts-ignore
    admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    //@ts-ignore
    const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
    const deps: AskDeps = {
      runReadTool: readTools(supabase, org),
      callModel: async (r) => {
        const msg = await anthropic.messages.create({ model: ASK_MODEL, max_tokens: 4000, system: r.system, messages: r.messages, tools: r.tools });
        // Collected here, not from the turn, so a later failure still bills the calls that happened.
        usage.push({ call: 'ask', model: ASK_MODEL, inputTokens: msg.usage.input_tokens, outputTokens: msg.usage.output_tokens, costUsd: costUsd(ASK_MODEL, msg.usage) });
        return { content: msg.content, usage: msg.usage, stop_reason: msg.stop_reason };
      },
    };
    const turn = await runAsk(history, message.trim(), deps);
    await logUsage();
    return json(turn);
  } catch (error) {
    console.error('[ask]', error);
    await logUsage().catch(() => {});
    return json({ error: 'The assistant could not answer just now. Try again.' }, 502);
  }
});
