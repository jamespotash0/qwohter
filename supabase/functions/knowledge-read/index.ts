/**
 * Knowledge: suggests a title and type for a dropped file, and transcribes pages without text. Owners and admins only.
 * Requests and parsing are in ../_shared/knowledge/read.ts (tested in src/test/knowledge).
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
import { costUsd } from '../_shared/proposal-engine/generate.ts';
import { KNOWLEDGE_MODEL, parseSuggestion, suggestRequest, TRANSCRIBE_CALL, TRANSCRIBE_LIMIT, transcribeRequest } from '../_shared/knowledge/read.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Claude takes images up to 5 MB; base64 is a third longer.
const MAX_IMAGE = 6_900_000;

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Missing authorization header' }, 401);
    //@ts-ignore
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return json({ error: 'Unauthorized' }, 401);

    const body = await req.json().catch(() => null) as { organizationId?: unknown; filename?: unknown; text?: unknown; image?: unknown } | null;
    const org = body?.organizationId;
    if (typeof org !== 'string' || !UUID.test(org)) return json({ error: 'organizationId is required' }, 400);
    const { data: member } = await supabase.from('memberships').select('role')
      .eq('user_id', user.id).eq('organization_id', org).eq('status', 'Active').maybeSingle();
    // Matches the knowledge tables' RLS.
    if (!member || !['Owner', 'Admin'].includes(member.role)) return json({ error: 'Only owners and admins can add to Knowledge.' }, 403);

    //@ts-ignore
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const limited = await aiLimit(admin, org, user.id);
    if (limited) return json({ error: limited }, 429);
    //@ts-ignore
    const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY'), timeout: 60_000, maxRetries: 1 });
    const ask = async (call: string, request: ReturnType<typeof suggestRequest> | ReturnType<typeof transcribeRequest>) => {
      const msg = await anthropic.messages.create({ model: KNOWLEDGE_MODEL, ...request });
      const { error } = await admin.from('proposal_ai_usage').insert({
        organization_id: org, user_id: user.id, call, model: KNOWLEDGE_MODEL, input_tokens: msg.usage.input_tokens, output_tokens: msg.usage.output_tokens, cost_usd: costUsd(KNOWLEDGE_MODEL, msg.usage),
      });
      if (error) console.error('[knowledge-read] usage not recorded', error.message);
      // A refusal or a cut-off answer is not the page.
      if (msg.stop_reason !== 'end_turn') throw new Error(`stopped: ${msg.stop_reason}`);
      // deno-lint-ignore no-explicit-any
      return msg.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('') as string;
    };

    if (typeof body?.image === 'string') {
      if (!body.image || body.image.length > MAX_IMAGE) return json({ error: 'That page is too large to read.' }, 400);
      const month = new Date();
      const { count, error } = await admin.from('proposal_ai_usage').select('id', { count: 'exact', head: true })
        .eq('organization_id', org).eq('call', TRANSCRIBE_CALL).gte('created_at', new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1)).toISOString());
      if (error) throw new Error(error.message);
      if ((count ?? 0) >= TRANSCRIBE_LIMIT) return json({ error: `Your company has read ${TRANSCRIBE_LIMIT.toLocaleString('en-US')} scanned pages this month, which is the limit. Try again next month.` }, 429);
      return json({ text: await ask(TRANSCRIBE_CALL, transcribeRequest(body.image)) });
    }

    if (typeof body?.filename !== 'string' || typeof body.text !== 'string') return json({ error: 'Send a page image, or a file name and its text.' }, 400);
    return json(parseSuggestion(await ask('knowledge_suggest', suggestRequest(body.filename, body.text)), body.filename));
  } catch (error) {
    console.error('[knowledge-read]', error);
    return json({ error: 'The AI could not read that just now.' }, 502);
  }
});
