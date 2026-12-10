/**
 * Proposal Engine Edge Function
 *
 * Writes or updates a proposal's document from its saved data, the org's kit and Claude.
 * All logic lives in ../_shared/proposal-engine (tested in src/test/proposal-engine); deps.ts does the IO.
 *
 * Required Supabase Secrets: ANTHROPIC_API_KEY
 */
//@ts-ignore
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
//@ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
//@ts-ignore
import Anthropic from 'npm:@anthropic-ai/sdk@0.71.2';
import { generate } from '../_shared/proposal-engine/generate.ts';
import { requestFrom } from '../_shared/proposal-engine/quote-load.ts';
import { REQUEST_MS, makeDeps } from './deps.ts';
import { aiLimit } from '../_shared/ai/limits.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const startedAt = Date.now();
  // Database and storage calls stop at the same deadline as the request.
  const timed = (input: RequestInfo | URL, init?: RequestInit) =>
    fetch(input, { ...init, signal: AbortSignal.timeout(Math.max(1, startedAt + REQUEST_MS - Date.now())) });
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Missing authorization header' }, 401);

    //@ts-ignore
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader }, fetch: timed },
    });
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return json({ error: 'Unauthorized' }, 401);

    const request = requestFrom(await req.json().catch(() => null));
    if ('error' in request) return json({ error: request.error }, request.status);

    //@ts-ignore
    const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
    //@ts-ignore
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { global: { fetch: timed } });
    // A typed request is the costly, repeatable one; refreshes and first drafts are already capped by the draft budget.
    if (request.instruction) {
      const { data: p } = await supabase.from('proposals').select('organization_id').eq('id', request.proposalId).maybeSingle();
      const limited = p && await aiLimit(admin, p.organization_id, user.id);
      if (limited) return json({ error: limited }, 429);
    }
    const result = await generate(request, makeDeps(supabase, admin, user.id, anthropic, request, startedAt));

    if (result.status !== 200) {
      // The details are the model's own errors, which quote the template.
      if (result.details) console.error('[proposal-engine] failed checks', request.proposalId, result.details.join(' | '));
      return json({ error: result.error }, result.status);
    }
    // Named fields only: the model and its cost stay on the server with the template and its values.
    const { renderId, version, html, source, variationId, proposalVersionId, current, lockedChanges, note } = result;
    return json({ renderId, version, html, source, variationId, proposalVersionId, current, lockedChanges, note });
  } catch (error) {
    console.error('[proposal-engine]', error);
    return json({ error: error instanceof Error ? error.message : 'Unknown error' }, 502);
  }
});
