/** Sending a quote proposal for signature, and the links already sent. */

import { supabase } from '@/integrations/supabase/client';
import { needsRefresh, type SavedDocument } from '@/components/features/bids/documentState';
import { EngineError, requestDocument } from '@/services/proposalDocumentService';
import { NOT_SENT, STALE, type SendRequest } from '@shared/signing/send.ts';
import { quoteClosed, signingBlock } from '@shared/signing/status.ts';

export type SendInput = SendRequest;
export interface SendResult { tokenId: string; signingUrl: string; emailSent: boolean; emailError: string | null; resent: boolean }
export class SendError extends Error {
  constructor(message: string, readonly issues: string[] = []) { super(message); }
}

export async function sendQuote(body: SendInput): Promise<SendResult> {
  const { data, error } = await supabase.functions.invoke('send-quote', { body });
  if (!error) return data as SendResult;
  if (!(error.context instanceof Response)) throw new SendError("We couldn't reach the server. Check your connection and try again.");
  // Only our function answers with `error`; a gateway's own words mean nothing to a dealer.
  const answer = (await error.context.json().catch(() => null)) as { error?: string; issues?: string[] } | null;
  throw new SendError(answer?.error ?? NOT_SENT, answer?.issues);
}

/** The document a send would go out with, in the words printed on it. */
export interface ReadyDocument {
  renderId: string; variationId: string; versionId: string;
  number: string; total: string; deposit: string | null; validityDays: number | null;
  /** The render the AI wrote this from; the same after a refresh by code. */
  writtenId: string;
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
    .select('number:view_snapshot->proposal->>number, total:view_snapshot->pricing->>total, depositPct:view_snapshot->terms->>depositPct, deposit:view_snapshot->terms->>depositAmount, validityDays:view_snapshot->terms->>validityDays')
    .eq('id', reply.renderId).single();
  if (error) throw new Error(`Could not load the document: ${error.message}`);
  const d = data as unknown as Record<'number' | 'total' | 'depositPct' | 'deposit' | 'validityDays', string | null>;
  return {
    saved: reply,
    ready: {
      renderId: reply.renderId, variationId: reply.variationId, versionId: reply.proposalVersionId,
      number: d.number ?? '', total: d.total ?? '', deposit: Number(d.depositPct) > 0 ? `${d.depositPct}% (${d.deposit})` : null, validityDays: Number(d.validityDays) || null,
      writtenId: await fetchWrittenId(reply.renderId), note: first.note ?? reply.note,
    },
  };
}

export interface SentLink {
  id: string; access_token: string; client_name: string | null; client_email: string; client_company: string | null;
  status: string; created_at: string | null; first_viewed_at: string | null; signed_at: string | null; expires_at: string | null;
  proposal_version_id: string | null; variation_id: string | null; total_cents: number | null;
  documentNumber: string | null;
  signedPdfPath: string | null;
  /** False when no email with this link went out; null when that wasn't recorded. */
  emailed: boolean | null;
}

const COLUMNS = `id, access_token, client_name, client_email, client_company, status, created_at, first_viewed_at, signed_at, expires_at,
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

export type LinkStatus = 'Sent' | 'Viewed' | 'Signed' | 'Replaced' | 'Cancelled' | 'Expired' | 'Closed';

export function linkStatus(link: SentLink, all: SentLink[], proposalStatus: string | null, now = new Date()): LinkStatus {
  const block = signingBlock(link, now);
  if (block?.code === 'already_signed') return 'Signed';
  if (block?.code === 'expired') return 'Expired';
  if (block) {
    // Revoked covers both. record_quote_send replaces links on another version, or for the same customer and variation.
    const replaced = all.some(l => (l.created_at ?? '') > (link.created_at ?? '') && (l.proposal_version_id !== link.proposal_version_id
      || (l.variation_id === link.variation_id && l.client_email.toLowerCase() === link.client_email.toLowerCase())));
    return replaced ? 'Replaced' : 'Cancelled';
  }
  if (quoteClosed({ flow: 'quote', status: proposalStatus })) return 'Closed';
  return link.status.toLowerCase() === 'viewed' ? 'Viewed' : 'Sent';
}

export async function cancelLink(id: string): Promise<void> {
  // Only an open link: one the customer signed a moment ago must not look cancelled.
  const { data, error } = await supabase.from('proposal_signing_tokens').update({ status: 'Revoked' })
    .eq('id', id).in('status', ['Pending', 'Viewed']).select('id');
  if (error) throw new Error("The link couldn't be cancelled. Try again.");
  if (!data.length) throw new Error('This link was already signed, replaced or cancelled.');
}

export async function signedPdfUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from('proposal-documents').createSignedUrl(path, 60);
  if (error) throw new Error("The signed PDF couldn't be opened. Try again.");
  return data.signedUrl;
}
