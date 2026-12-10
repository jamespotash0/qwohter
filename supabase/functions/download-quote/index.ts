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
import { savedHtml } from '../_shared/proposal-engine/saved-html.ts';
import { NO_PDF, Refused, downloadRequest, renderPdf } from '../_shared/signing/make-pdf.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
//@ts-ignore
const env = (name: string): string | undefined => Deno.env.get(name);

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

    const { html } = await savedHtml(supabase, ask);
    const pdf = await renderPdf(html, { url: env('PDF_RENDER_URL'), secret: env('PDF_RENDER_SECRET') });
    return new Response(pdf, { headers: { ...corsHeaders, 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof Refused) return json({ error: error.message }, error.status);
    console.error('[download-quote]', error);
    return json({ error: NO_PDF }, 502);
  }
});
