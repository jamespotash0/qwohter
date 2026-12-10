/**
 * Export Google Doc Edge Function
 *
 * Copies one saved quote document into the org's Google Drive as an editable Google Doc. A copy only:
 * edits there never come back, and signing always uses the saved document.
 *
 * Required Supabase Secrets: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
 */
//@ts-ignore
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
//@ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getOrCreateProposalFolder, getOrgGoogleAccessToken, uploadToDrive } from '../_shared/google/drive.ts';
import { savedHtml } from '../_shared/proposal-engine/saved-html.ts';
import { Refused, downloadRequest } from '../_shared/signing/make-pdf.ts';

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

    // Read as the caller first: RLS decides who may see the document. Only the org's token needs the service role.
    const doc = await savedHtml(supabase, ask);
    const admin = createClient(env('SUPABASE_URL')!, env('SUPABASE_SERVICE_ROLE_KEY')!);
    const google = await getOrgGoogleAccessToken(admin, doc.organizationId);
    if (!google) throw new Refused(409, 'Google isn\'t connected. An admin can connect it in Settings > Integrations.');

    const folderId = (await getOrCreateProposalFolder(google.accessToken, google.folderId, doc.number, doc.projectName)) ?? google.folderId;
    const file = await uploadToDrive(google.accessToken, {
      name: doc.title, folderId, body: doc.html, contentType: 'text/html; charset=UTF-8', saveAs: 'application/vnd.google-apps.document',
    });
    return json({ url: file.webViewLink });
  } catch (error) {
    if (error instanceof Refused) return json({ error: error.message }, error.status);
    console.error('[export-google-doc]', error);
    return json({ error: "The Google Doc couldn't be made. Try again." }, 502);
  }
});
