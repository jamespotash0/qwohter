/**
 * Send Quote Edge Function
 *
 * Sends one variation of a quote proposal to one customer for signature: checks it, prints the saved document to a PDF,
 * records the send and emails the link. Rules live in ../_shared/signing (tested in src/test/signing); this file does the IO.
 *
 * Required Supabase Secrets: PDF_RENDER_URL, PDF_RENDER_SECRET, APP_URL, RESEND_API_KEY
 */
//@ts-ignore
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
//@ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
//@ts-ignore
import * as pdfLib from 'npm:pdf-lib@1.17.1';
//@ts-ignore
import * as pdfjs from 'npm:pdfjs-dist@4.8.69/legacy/build/pdf.mjs';
import { LOCKED } from '../_shared/bid/lock.ts';
import { fmtCents } from '../_shared/bid/money.ts';
import { snapshotFrom } from '../_shared/bid/snapshot.ts';
import { printDocument } from '../_shared/proposal-engine/print.ts';
import { renderSaved } from '../_shared/proposal-engine/repeat.ts';
import { sendSigningEmail } from '../_shared/signing/email.ts';
import { Refused, readLogo, renderPdf } from '../_shared/signing/make-pdf.ts';
import { computePdfHash } from '../_shared/signing/pdf.ts';
import { type QuotePositions, findQuoteBlanks, prepareQuotePdf } from '../_shared/signing/quote-pdf.ts';
import { CHANGED, NOT_SENT, ORG_SENDS_PER_DAY, SENDS_PER_HOUR, STALE, type SendRequest, earlierEmail, sendIssues, sendRequest, signingOrigin } from '../_shared/signing/send.ts';
import { type Link, recordSend } from '../_shared/signing/settle.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const BUCKET = 'proposal-documents';
const EMAIL_MS = 10_000;

// deno-lint-ignore no-explicit-any
type Client = any;
//@ts-ignore
const env = (name: string): string | undefined => Deno.env.get(name);

// deno-lint-ignore no-explicit-any
async function read(what: string, query: PromiseLike<{ data: any; error: { message: string } | null }>) {
  const { data, error } = await query;
  if (error) throw new Error(`Could not load ${what}: ${error.message}`);
  return data;
}

const newestRender = (supabase: Client, req: SendRequest, columns: string) => read('the document', supabase.from('proposal_renders').select(columns)
  .eq('proposal_id', req.proposalId).eq('variation_id', req.variationId).eq('proposal_version_id', req.versionId).order('version', { ascending: false }).limit(1).maybeSingle());

/** Everything the send is checked against, read as the caller. */
async function check(supabase: Client, req: SendRequest) {
  const proposal = await read('the proposal', supabase.from('proposals')
    .select('id, organization_id, flow, status, current_version_id, proposal_number, project_name').eq('id', req.proposalId).eq('flow', 'quote').maybeSingle());
  if (!proposal) throw new Refused(404, 'Proposal not found.');
  if (!['Draft', 'Submitted', 'On-Hold'].includes(proposal.status)) throw new Refused(409, LOCKED);
  if (!proposal.current_version_id) throw new Refused(409, 'Price this proposal first.');
  if (proposal.current_version_id !== req.versionId) throw new Refused(409, STALE);

  const of = (table: string, columns: string) => supabase.from(table).select(columns).eq('proposal_id', proposal.id);
  const [version, variations, lines, files, org] = await Promise.all([
    read('the priced version', of('proposal_versions', 'id, number, snapshot, ops, totals').eq('id', req.versionId).maybeSingle()),
    read('the variations', of('proposal_variations', 'id, name, sort, status')),
    read('the lines', of('proposal_lines', '*').is('removed_at', null)),
    read('the files', of('proposal_files', 'id, status, kind, check_result, attachment_id')),
    read('the company', supabase.from('organizations').select('name, logo_data').eq('id', proposal.organization_id).single()),
  ]);
  const priced = version?.totals?.variations?.find((v: { variationId: string }) => v.variationId === req.variationId);
  const live = variations.some((v: { id: string; status: string }) => v.id === req.variationId && v.status !== 'archived');
  if (!priced || !live || !version.snapshot.variations.some((v: { id: string }) => v.id === req.variationId)) {
    throw new Refused(409, "That variation isn't in the current price. Pick another, or apply a price in the chat.");
  }

  const attachmentIds = files.map((f: { attachment_id: string | null }) => f.attachment_id).filter(Boolean);
  const names = new Map((attachmentIds.length ? await read('the file names', supabase.from('attachments').select('id, file_name').in('id', attachmentIds)) : [])
    .map((a: { id: string; file_name: string }) => [a.id, a.file_name]));
  // deno-lint-ignore no-explicit-any
  const docs = files.map((f: any) => ({ ...f, name: names.get(f.attachment_id) ?? f.kind }));
  const issues = sendIssues(version, snapshotFrom(variations, lines), docs, lines);
  if (issues.length) throw new Refused(409, `Not sent: ${issues.length} to fix first.`, issues);

  const render = await newestRender(supabase, req, 'id, template_html, view_snapshot');
  // The second check can only fail if a saved document and its price disagree; such a document must never go out.
  if (render?.id !== req.renderId || render.view_snapshot.pricing.total !== fmtCents(priced.sellCents)) throw new Refused(409, CHANGED);
  return { proposal, org, render, totalCents: priced.sellCents as number };
}
type Checked = Awaited<ReturnType<typeof check>>;

/** The logo as the engine reads it. A different one than the document was saved with is one the dealer hasn't seen. */
async function logoData(supabase: Client, { proposal, org, render }: Checked): Promise<string> {
  const logo = await readLogo(supabase, proposal.organization_id, org.logo_data);
  if (logo.ref !== render.view_snapshot.company.logo) throw new Refused(409, CHANGED);
  return logo.data;
}

async function makePdf(supabase: Client, req: SendRequest, c: Checked): Promise<{ bytes: Uint8Array; positions: QuotePositions }> {
  const view = c.render.view_snapshot;
  const body = renderSaved(c.render.template_html, view, await logoData(supabase, c));
  const printed = await renderPdf(printDocument(body, `${view.proposal.number} ${view.info.projectName ?? ''}`.trim(), { acceptedFor: req.client.company ?? req.client.name }), { url: env('PDF_RENDER_URL'), secret: env('PDF_RENDER_SECRET') });
  const positions = await findQuoteBlanks(pdfjs, printed);
  // printDocument always writes exactly one place to sign, so this is our bug and nothing the dealer can fix.
  if (!positions) throw new Error(`No single place to sign in the PDF of document ${c.render.id}`);
  return { bytes: await prepareQuotePdf(pdfLib, printed, positions), positions };
}

async function record(supabase: Client, admin: Client, userId: string, req: SendRequest, c: Checked, known: Set<string>, pdf: Awaited<ReturnType<typeof makePdf>>): Promise<Link> {
  const { proposal, totalCents } = c;
  // Unique per request: two clicks in one second must not share, and then delete, one file.
  const number = String(c.render.view_snapshot.proposal.number || 'proposal').replace(/[^a-zA-Z0-9-]/g, '_');
  const path = `${proposal.organization_id}/proposals/${proposal.id}/${number}_unsigned_${crypto.randomUUID()}.pdf`;
  const files = admin.storage.from(BUCKET);
  const { error: uploadError } = await files.upload(path, pdf.bytes, { contentType: 'application/pdf', upsert: false });
  if (uploadError) throw new Error(`Could not save the PDF: ${uploadError.message}`);

  const p = {
    proposal_id: proposal.id, version_id: req.versionId, variation_id: req.variationId, render_id: req.renderId, total_cents: totalCents,
    client_email: req.client.email, client_name: req.client.name, client_company: req.client.company,
    pdf_path: path, pdf_hash: await computePdfHash(pdf.bytes), signature_positions: pdf.positions,
    expires_at: new Date(Date.now() + req.expiresInDays * 86_400_000).toISOString(), sent_by: userId,
  };
  const links = () => admin.from('proposal_signing_tokens');
  const result = await recordSend({
    // Printing can take a minute, and someone may have reworded the document meanwhile.
    isNewest: async () => (await newestRender(supabase, req, 'id'))?.id === req.renderId,
    record: () => admin.rpc('record_quote_send', { p }),
    findByPdf: async () => {
      const { data } = await links().select('token_id:id, access_token').eq('unsigned_pdf_path', path).maybeSingle();
      return data && { ...data, is_new: true };
    },
    details: (id) => read('the earlier link', links().select('name:client_name, company:client_company').eq('id', id).single()),
    cancel: async (id) => {
      const { data, error } = await links().update({ status: 'Revoked' }).eq('id', id).in('status', ['Pending', 'Viewed']).select('id');
      return { cancelled: !!data?.length, error };
    },
    dropPdf: async () => {
      const { error } = await files.remove([path]);
      if (error) console.error('[send-quote] unused PDF not deleted', path, error.message);
    },
  }, req.client, known);
  if ('error' in result) throw new Refused(result.status, result.error);
  return result.link;
}

/** Emails the link and logs the send. Never throws: the link works whether or not the email went out. */
async function deliver(admin: Client, userId: string, req: SendRequest, c: Checked, link: Link, signingUrl: string) {
  if (!link.is_new) {
    // The other click of a double click may still be emailing.
    for (let waited = 0; waited <= EMAIL_MS + 2000; waited += 500) {
      const { data } = await admin.from('proposal_signing_activity').select('created_at, event_data')
        .eq('signing_token_id', link.token_id).eq('event_type', 'Sent').order('created_at', { ascending: false }).limit(1).maybeSingle();
      const earlier = earlierEmail(data, req.message, new Date());
      if (earlier === 'sent') return { emailSent: true, emailError: null };
      if (earlier === 'send') break;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  const { number } = c.render.view_snapshot.proposal;
  const projectName = c.proposal.project_name || 'Your Project';
  let emailError: string | null = null;
  const resendApiKey = env('RESEND_API_KEY');
  if (!resendApiKey) emailError = 'Email service not configured';
  else {
    try {
      await sendSigningEmail({
        resendApiKey, to: req.client.email, clientName: req.client.name, proposalNumber: number, projectName, organizationName: c.org.name || 'Your contractor',
        signingUrl, subject: `Please sign: ${number} - ${projectName}`, customBody: req.message ?? undefined, signal: AbortSignal.timeout(EMAIL_MS),
      });
    } catch (e) {
      console.error('[send-quote] email failed', e);
      emailError = "The email didn't go out.";
    }
  }
  const { error } = await admin.from('proposal_signing_activity').insert({
    organization_id: c.proposal.organization_id, proposal_id: c.proposal.id, signing_token_id: link.token_id, event_type: 'Sent',
    event_data: { sent_to: req.client.email, sent_by_user_id: userId, custom_body: req.message, email_sent: !emailError, resent: !link.is_new },
  });
  if (error) console.error('[send-quote] activity not recorded', error.message);
  return { emailSent: !emailError, emailError };
}

/** Links made and emails repeated both count, so retrying one link can't flood a customer. */
async function overLimit(admin: Client, userId: string, orgId: string): Promise<string | null> {
  const hour = new Date(Date.now() - 3_600_000).toISOString();
  const day = new Date(Date.now() - 86_400_000).toISOString();
  const recent = (table: string, since: string) => admin.from(table).select('id', { count: 'exact', head: true }).eq('organization_id', orgId).gte('created_at', since);
  const counts = await Promise.all([
    recent('proposal_signing_tokens', hour).eq('sent_by', userId),
    recent('proposal_signing_activity', hour).eq('event_type', 'Sent').eq('event_data->>sent_by_user_id', userId),
    recent('proposal_signing_activity', day).eq('event_type', 'Sent'),
  ]);
  for (const { error } of counts) if (error) throw new Error(`Could not count recent sends: ${error.message}`);
  if ((counts[2].count ?? 0) >= ORG_SENDS_PER_DAY) return `Your company has sent ${ORG_SENDS_PER_DAY} proposals in the last day. Try again tomorrow.`;
  return counts.slice(0, 2).some(({ count }) => (count ?? 0) >= SENDS_PER_HOUR)
    ? `You've sent ${SENDS_PER_HOUR} proposals in the last hour. Try again later.` : null;
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Missing authorization header' }, 401);
    const supabase = createClient(env('SUPABASE_URL')!, env('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) return json({ error: 'Unauthorized' }, 401);

    const request = sendRequest(await req.json().catch(() => null));
    if ('error' in request) return json(request, 400);

    // Before anything slow: a link made after this is someone's later send. Other customers' ids do no harm here.
    const open: { id: string }[] = await read('the open links', supabase.from('proposal_signing_tokens').select('id')
      .eq('proposal_id', request.proposalId).eq('variation_id', request.variationId).in('status', ['Pending', 'Viewed']));
    const checked = await check(supabase, request);
    // Service role from here: the caller's own access is established.
    const admin = createClient(env('SUPABASE_URL')!, env('SUPABASE_SERVICE_ROLE_KEY')!);
    const limited = await overLimit(admin, user.id, checked.proposal.organization_id);
    if (limited) return json({ error: limited }, 429);
    const link = await record(supabase, admin, user.id, request, checked, new Set(open.map((l) => l.id)), await makePdf(supabase, request, checked));
    const signingUrl = `${signingOrigin(env('APP_URL'), req.headers.get('origin'))}/sign/${link.access_token}`;
    const email = await deliver(admin, user.id, request, checked, link, signingUrl);
    return json({ tokenId: link.token_id, signingUrl, ...email, resent: !link.is_new });
  } catch (error) {
    if (error instanceof Refused) return json({ error: error.message, ...(error.issues && { issues: error.issues }) }, error.status);
    console.error('[send-quote]', error);
    return json({ error: NOT_SENT }, 502);
  }
});
