/** Sending a quote proposal for signature, and the links already sent. */

import { supabase } from '@/integrations/supabase/client';
import { needsRefresh, type SavedDocument } from '@/components/features/bids/documentState';
import { EngineError, requestDocument } from '@/services/proposalDocumentService';
import { fmtCents } from '@shared/bid/money.ts';
import { STALE, type SendRequest } from '@shared/signing/send.ts';
import { MAYBE_SENT } from '@shared/signing/settle.ts';
import { quoteClosed, signingBlock } from '@shared/signing/status.ts';

export type SendInput = SendRequest;
export interface SendResult { tokenId: string; signingUrl: string; emailSent: boolean; emailError: string | null; resent: boolean }
export class SendError extends Error {
  constructor(message: string, readonly issues: string[] = []) { super(message); }
}

// The server's slowest send is about 137 s: two 55 s prints 5 s apart, 12 s for a double click's email, 10 s for its own.
// Supabase ends a request that hasn't answered after 150 s, so by now no answer is coming.
export const SEND_TIMEOUT_MS = 160_000;

export async function sendQuote(body: SendInput): Promise<SendResult> {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Raced as well as aborted: signing in again before the request can hang too, and an aborted request never starts.
  const late = new Promise<null>(resolve => { timer = setTimeout(() => { stop.abort(); resolve(null); }, SEND_TIMEOUT_MS); });
  const reply = await Promise.race([supabase.functions.invoke('send-quote', { body, signal: stop.signal }).catch(() => null), late]);
  clearTimeout(timer);
  if (reply && !reply.error && reply.data?.signingUrl) return reply.data as SendResult;
  const res = reply?.error?.context;
  const answer = (res instanceof Response ? await res.json().catch(() => null) : null) as { error?: unknown; issues?: string[] } | null;
  // Only our function answers with `error`. Anything else, a gateway's error included, doesn't say whether it went out.
  if (typeof answer?.error === 'string') throw new SendError(answer.error, answer.issues);
  throw new SendError(MAYBE_SENT);
}

/** The document a send would go out with, in the words printed on it. */
export interface ReadyDocument {
  renderId: string; variationId: string; versionId: string;
  number: string; total: string; deposit: string | null; validityDays: number | null;
  /** The render the AI wrote this from; the same after a refresh by code. */
  writtenId: string;
  /** The proposal's customer, as far as the document prints it. */
  madeOutTo: { name?: string; company?: string };
  note?: string;
}

/** The newest render the AI wrote, at or before this one. Code's own refreshes ('refill') keep its text. */
export async function fetchWrittenId(renderId: string): Promise<string> {
  const { data: render, error } = await supabase.from('proposal_renders').select('id, proposal_id, variation_id, version, source').eq('id', renderId).single();
  if (error) throw new Error(`Could not load the document: ${error.message}`);
  if (render.source !== 'refill' || !render.variation_id) return render.id;
  const { data, error: olderError } = await supabase.from('proposal_renders').select('id')
    .eq('proposal_id', render.proposal_id).eq('variation_id', render.variation_id).neq('source', 'refill').lt('version', render.version)
    .order('version', { ascending: false }).limit(1).maybeSingle();
  if (olderError) throw new Error(`Could not load the document: ${olderError.message}`);
  return data?.id ?? render.id;
}

/** Asks the engine, so the date is today's. There is no AI call when the saved document still fits. */
export async function prepareDocument(proposalId: string, variationId: string): Promise<{ ready: ReadyDocument; saved: SavedDocument }> {
  const first = await requestDocument({ proposalId, variationId });
  const reply = needsRefresh(first, false) ? await requestDocument({ proposalId, variationId }) : first;
  if (!reply.current || !reply.proposalVersionId) throw new EngineError(STALE, 409);
  const { data, error } = await supabase.from('proposal_renders')
    .select('number:view_snapshot->proposal->>number, total:view_snapshot->pricing->>total, depositPct:view_snapshot->terms->>depositPct, deposit:view_snapshot->terms->>depositAmount, validityDays:view_snapshot->terms->>validityDays, clientName:view_snapshot->info->>clientName, clientCompany:view_snapshot->info->>clientCompany, locked:view_snapshot->locked, template_html')
    .eq('id', reply.renderId).single();
  if (error) throw new Error(`Could not load the document: ${error.message}`);
  const d = data as unknown as Record<'number' | 'total' | 'depositPct' | 'deposit' | 'validityDays' | 'clientName' | 'clientCompany', string | null> & { template_html: string; locked: Record<string, string> | null };
  const text = [d.template_html, ...Object.values(d.locked ?? {})].join(' ');
  const printed = (slot: 'clientName' | 'clientCompany') => (new RegExp(`\\{\\{\\s*info\\.${slot}\\s*\\}\\}`).test(text) ? d[slot]?.trim() : undefined);
  return {
    saved: reply,
    ready: {
      renderId: reply.renderId, variationId: reply.variationId, versionId: reply.proposalVersionId,
      number: d.number ?? '', total: d.total ?? '', deposit: Number(d.depositPct) > 0 ? `${d.depositPct}% (${d.deposit})` : null, validityDays: Number(d.validityDays) || null,
      madeOutTo: { name: printed('clientName'), company: printed('clientCompany') }, writtenId: await fetchWrittenId(reply.renderId), note: first.note ?? reply.note,
    },
  };
}

export interface SentLink {
  id: string; access_token: string; client_name: string | null; client_email: string; client_company: string | null;
  status: string; created_at: string | null; updated_at: string | null; first_viewed_at: string | null; signed_at: string | null; expires_at: string | null;
  proposal_version_id: string | null; variation_id: string | null; total_cents: number | null;
  documentNumber: string | null;
  signedPdfPath: string | null;
  /** False when no email with this link went out; null when that wasn't recorded. */
  emailed: boolean | null;
}

const COLUMNS = `id, access_token, client_name, client_email, client_company, status, created_at, updated_at, first_viewed_at, signed_at, expires_at,
  proposal_version_id, variation_id, total_cents, document:proposal_renders(number:view_snapshot->proposal->>number),
  signatures:proposal_signatures(signed_pdf_path), sends:proposal_signing_activity(event_type, event_data)`;

export async function fetchSentLinks(proposalId: string): Promise<SentLink[]> {
  const { data, error } = await supabase.from('proposal_signing_tokens').select(COLUMNS)
    .eq('proposal_id', proposalId).eq('sends.event_type', 'Sent').order('created_at', { ascending: false });
  if (error) throw new Error(`Could not load what was sent: ${error.message}`);
  type Row = Omit<SentLink, 'documentNumber' | 'signedPdfPath' | 'emailed'> & {
    document: { number: string | null } | null; signatures: { signed_pdf_path: string | null }[]; sends: { event_data: { email_sent?: boolean } | null }[];
  };
  return (data as unknown as Row[]).map(({ document, signatures, sends, ...link }) => ({
    ...link, documentNumber: document?.number ?? null, signedPdfPath: signatures.find(s => s.signed_pdf_path)?.signed_pdf_path ?? null,
    emailed: sends.length ? sends.some(s => s.event_data?.email_sent) : null,
  }));
}

export type LinkStatus = 'Sent' | 'Viewed' | 'Signed' | 'Replaced' | 'Cancelled' | 'Expired' | 'Closed' | 'Paused';

export function linkStatus(link: SentLink, all: SentLink[], proposalStatus: string | null, now = new Date()): LinkStatus {
  const block = signingBlock(link, now);
  if (block?.code === 'already_signed') return 'Signed';
  if (block?.code === 'expired') return 'Expired';
  if (block) {
    // Revoked covers both. record_quote_send replaces links on another version, or for the same customer and variation.
    const replaced = all.some(l => (l.created_at ?? '') > (link.created_at ?? '') && (l.proposal_version_id !== link.proposal_version_id
      || (l.variation_id === link.variation_id && l.client_email.toLowerCase() === link.client_email.toLowerCase())));
    if (replaced) return 'Replaced';
    // A signature revokes the other open links in the same transaction, so at its own signed_at. Any other time is the dealer's cancel.
    return all.some(l => l.signed_at && link.updated_at === l.signed_at) ? 'Closed' : 'Cancelled';
  }
  // Off hold, the same link signs again.
  if (proposalStatus === 'On-Hold') return 'Paused';
  if (quoteClosed({ flow: 'quote', status: proposalStatus })) return 'Closed';
  return link.status.toLowerCase() === 'viewed' ? 'Viewed' : 'Sent';
}

export const customerOf = (l: SentLink) => (l.client_name?.trim() ? l.client_name : l.client_email);

/** Links that can still be signed although a newer version was applied: applying a price doesn't cancel what is out. */
export const olderOffers = (links: SentLink[] | undefined, status: string | null, currentVersionId: string | null, now = new Date()): SentLink[] =>
  (links ?? []).filter(l => status === 'Submitted' && l.proposal_version_id !== currentVersionId && ['Sent', 'Viewed'].includes(linkStatus(l, links!, status, now)));

export const stillSigns = (l: SentLink, versions: { id: string; number: number }[]) =>
  `${customerOf(l)} can still sign the older version ${versions.find(v => v.id === l.proposal_version_id)?.number ?? ''}${l.total_cents === null ? '' : ` (${fmtCents(l.total_cents)})`}`;

export async function cancelLink(id: string): Promise<void> {
  // Only an open link: one the customer signed a moment ago must not look cancelled.
  const { data, error } = await supabase.from('proposal_signing_tokens').update({ status: 'Revoked' })
    .eq('id', id).in('status', ['Pending', 'Viewed']).select('id');
  if (error) throw new Error("We couldn't confirm the link was cancelled. Try again.");
  if (!data.length) throw new Error('This link was already signed, replaced or cancelled.');
}

/** fileName: the link saves the file under that name instead of opening it. */
export async function signedPdfUrl(path: string, fileName?: string): Promise<string> {
  const { data, error } = await supabase.storage.from('proposal-documents').createSignedUrl(path, 60, fileName ? { download: fileName } : undefined);
  if (error) throw new Error("The signed PDF couldn't be opened. Try again.");
  return data.signedUrl;
}
