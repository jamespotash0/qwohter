/**
 * Download Quote Edge Function
 *
 * One saved document of a quote proposal as a PDF. Reads as the caller and writes nothing, so it works on locked proposals too.
 *
 * Required Supabase Secrets: PDF_RENDER_URL, PDF_RENDER_SECRET
 */
//@ts-ignore
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
//@ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { printDocument } from '../_shared/proposal-engine/print.ts';
import { renderSaved } from '../_shared/proposal-engine/repeat.ts';
import { NO_PDF, Refused, downloadRequest, matchesPrice, readLogo, renderPdf } from '../_shared/signing/make-pdf.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
//@ts-ignore
const env = (name: string): string | undefined => Deno.env.get(name);

// deno-lint-ignore no-explicit-any
async function read(what: string, query: PromiseLike<{ data: any; error: { message: string } | null }>) {
  const { data, error } = await query;
  if (error) throw new Error(`Could not load ${what}: ${error.message}`);
  return data;
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Missing authorization header' }, 401);
    const supabase = createClient(env('SUPABASE_URL')!, env('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return json({ error: 'Unauthorized' }, 401);

    const ask = downloadRequest(await req.json().catch(() => null));
    if ('error' in ask) return json(ask, 400);

    const [proposal, render] = await Promise.all([
      read('the proposal', supabase.from('proposals').select('id, organization_id, client_name, client_company').eq('id', ask.proposalId).eq('flow', 'quote').maybeSingle()),
      read('the document', supabase.from('proposal_renders').select('template_html, view_snapshot, proposal_version_id')
        .eq('id', ask.renderId).eq('proposal_id', ask.proposalId).eq('variation_id', ask.variationId).maybeSingle()),
    ]);
    if (!proposal || !render) throw new Refused(404, 'Proposal not found.');
    const [version, org] = await Promise.all([
      read('the priced version', supabase.from('proposal_versions').select('totals').eq('id', render.proposal_version_id).eq('proposal_id', proposal.id).maybeSingle()),
      read('the company', supabase.from('organizations').select('logo_data').eq('id', proposal.organization_id).single()),
    ]);
    const view = render.view_snapshot;
    if (!matchesPrice(view.pricing.total, version?.totals ?? null, ask.variationId)) throw new Refused(409, 'The document changed. Try again.');

    // Same arguments as the preview in the app, so the file is what's on screen.
    const logo = view.company?.logo ? (await readLogo(supabase, proposal.organization_id, org.logo_data)).data : '';
    const html = printDocument(renderSaved(render.template_html, view, logo), `${view.proposal.number} ${view.info.projectName ?? ''}`.trim(), {
      acceptedFor: [proposal.client_company, proposal.client_name].find((n: string | null) => n?.trim()) ?? undefined,
    });
    const pdf = await renderPdf(html, { url: env('PDF_RENDER_URL'), secret: env('PDF_RENDER_SECRET') });
    return new Response(pdf, { headers: { ...corsHeaders, 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof Refused) return json({ error: error.message }, error.status);
    console.error('[download-quote]', error);
    return json({ error: NO_PDF }, 502);
  }
});
