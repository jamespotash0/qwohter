/**
 * Knowledge, Write with AI: one turn about the article being edited. Returns a reply and, usually, a new draft; saves nothing. Owners and admins only.
 * The loop is ../_shared/ask/run.ts; prompt, tools and checks in ../_shared/knowledge (tested in src/test/knowledge).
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
import { logFailed, logPrompt, logTurn } from '../_shared/ask/activity.ts';
import { runAsk } from '../_shared/ask/run.ts';
import type { Usage } from '../_shared/bid/ingest.ts';
import { knowledgeReader } from '../_shared/knowledge/search.ts';
import { WRITE_MODEL, writeConfig, writeMessage } from '../_shared/knowledge/write.ts';
import { costUsd } from '../_shared/proposal-engine/generate.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HISTORY = 20;
const MAX_MESSAGE = 20_000;
const MAX_ARTICLE = 60_000;

// deno-lint-ignore no-explicit-any
type Client = any;

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const usage: Usage[] = [];
  let org: string | undefined;
  let admin: Client;
  let promptId: string | null = null;
  let userId: string | undefined;
  const logUsage = async () => {
    if (!usage.length || !org) return;
    const { error } = await admin.from('proposal_ai_usage').insert(usage.map((u) => ({
      organization_id: org, call: u.call, model: u.model, input_tokens: u.inputTokens, output_tokens: u.outputTokens, cost_usd: u.costUsd, user_id: userId ?? null,
    })));
    if (error) console.error('[knowledge-write] usage not recorded', error.message);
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
    userId = user.id;

    const body = await req.json().catch(() => null) as { organizationId?: unknown; article?: { title?: unknown; markdown?: unknown }; history?: unknown; message?: unknown } | null;
    const orgId = body?.organizationId;
    if (typeof orgId !== 'string' || !UUID.test(orgId)) return json({ error: 'organizationId is required' }, 400);
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > MAX_MESSAGE) return json({ error: `Write between 1 and ${MAX_MESSAGE.toLocaleString('en-US')} characters.` }, 400);
    const article = { title: String(body?.article?.title ?? '').slice(0, 200), markdown: String(body?.article?.markdown ?? '') };
    if (article.markdown.length > MAX_ARTICLE) return json({ error: 'This article is too long for the AI to edit. Split it into shorter ones.' }, 400);
    const history = (Array.isArray(body?.history) ? body!.history as { role?: unknown; content?: unknown }[] : [])
      .filter((h) => (h?.role === 'user' || h?.role === 'assistant') && typeof h.content === 'string' && h.content && h.content.length <= MAX_MESSAGE)
      .slice(-HISTORY) as { role: 'user' | 'assistant'; content: string }[];
    while (history[0]?.role === 'assistant') history.shift();

    const { data: member } = await supabase.from('memberships').select('role')
      .eq('user_id', user.id).eq('organization_id', orgId).eq('status', 'Active').maybeSingle();
    if (!member || !['Owner', 'Admin'].includes(member.role)) return json({ error: 'Only owners and admins can write articles.' }, 403);
    org = orgId;
    //@ts-ignore
    admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const limited = await aiLimit(admin, org, user.id);
    if (limited) return json({ error: limited }, 429);
    promptId = await logPrompt(admin, { org, userId: user.id, surface: 'knowledge', prompt: message });

    // What a draft's numbers may come from. The assistant's own replies don't count.
    const sources = [article.title, article.markdown, message, ...history.filter((h) => h.role === 'user').map((h) => h.content)];
    const reader = knowledgeReader(supabase, org);
    //@ts-ignore
    const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
    const turn = await runAsk(history, writeMessage(article, message), {
      runReadTool: async (name, input) => {
        if (name !== 'search_knowledge' && name !== 'read_knowledge') throw new Error(`Unknown tool: ${name}`);
        const out = await reader[name]((input ?? {}) as Record<string, unknown>);
        // Not the whole result: its ids are full of digits.
        if (name === 'read_knowledge') { const o = out as Record<string, unknown>; sources.push([o.title, o.file, o.page, o.sheet, o.text].filter((v) => v !== undefined).join('\n')); }
        return out;
      },
      callModel: async (r) => {
        const msg = await anthropic.messages.create({ model: WRITE_MODEL, max_tokens: 16000, output_config: { effort: 'medium' }, system: r.system, messages: r.messages, tools: r.tools });
        usage.push({ call: 'knowledge_write', model: WRITE_MODEL, inputTokens: msg.usage.input_tokens, outputTokens: msg.usage.output_tokens, costUsd: costUsd(WRITE_MODEL, msg.usage) });
        // A cut-off draft would replace the article with part of it.
        if (msg.stop_reason === 'max_tokens' || msg.stop_reason === 'refusal') throw new Error(`stopped: ${msg.stop_reason}`);
        return { content: msg.content, usage: msg.usage, stop_reason: msg.stop_reason };
      },
    }, writeConfig(sources));
    const draft = turn.actions.at(-1)?.params ?? null;
    const reply = turn.reply || (draft ? "Here's a draft." : "I couldn't write that. Try saying it another way.");
    // The draft is only text in the editor, so there's no action to report on.
    await logTurn(admin, promptId, { ...turn, reply, actions: [] });
    await logUsage();
    return json({ reply, article: draft, links: turn.links });
  } catch (error) {
    console.error('[knowledge-write]', error);
    await Promise.all([logUsage(), logFailed(admin, promptId)]).catch(() => {});
    return json({ error: 'The AI could not write that just now. Try again.' }, 502);
  }
});
