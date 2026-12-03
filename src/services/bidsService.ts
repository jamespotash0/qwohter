/** Bids: quote files in, lines out. Money is integer cents; sells come from the pricing module, not here. */

import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import type { CheckResult, LineStatus, Priced } from '@shared/bid/types.ts';
import { bidBlockers } from '@shared/bid/flags.ts';
import { allocateProposalNumber } from '@/services/numberingConfigService';
import { uploadAttachment, deleteAttachment } from '@/services/attachmentsService';

type Tables = Database['public']['Tables'];
export type Bid = Tables['bids']['Row'];
export type BidVariation = Tables['bid_variations']['Row'];
export type BidDocument = Tables['bid_documents']['Row'];
export type BidLine = Tables['bid_lines']['Row'];
export type BidVersion = Tables['bid_versions']['Row'];
export type BidMessage = Tables['bid_messages']['Row'];
export type BidLinePatch = Tables['bid_lines']['Update'];

export interface BidListRow extends Bid {
  variationCount: number;
  /** Live variations in sort order, each with its sell from the current version. */
  variations: { id: string; name: string; sellCents: number | null }[];
  minSellCents: number | null;
  maxSellCents: number | null;
  flagCount: number;
  clientName: string | null;
}

export interface BidDetail {
  bid: Bid;
  variations: BidVariation[];
  documents: BidDocument[];
  lines: BidLine[];
  versions: BidVersion[];
  messages: BidMessage[];
  /** attachment id -> file name; documents don't store one (zip members share their zip's). */
  fileNames: Record<string, string>;
}

export interface UploadResult {
  name: string;
  ok: boolean;
  error?: string;
  /** Files inside a zip that were already on the bid. */
  duplicates?: string[];
}

const fail = (what: string, error: { message: string }): never => {
  console.error(`[bidsService] ${what} failed:`, error);
  throw new Error(`${what} failed: ${error.message}`);
};

/** Sell totals per variation from a version's totals (the stored `Priced`). */
function sellsOf(totals: unknown): number[] {
  return ((totals as Partial<Priced> | null)?.variations ?? [])
    .map(v => v.sellCents)
    .filter((n): n is number => typeof n === 'number');
}

export async function listBids(orgId: string): Promise<BidListRow[]> {
  const { data: bids, error } = await supabase
    .from('bids')
    .select('*')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false });
  if (error) return fail('Loading proposals', error);
  if (!bids?.length) return [];

  const ids = bids.map(b => b.id);
  const versionIds = bids.map(b => b.current_version_id).filter((v): v is string => !!v);

  const companyIds = [...new Set(bids.map(b => b.company_id).filter((v): v is string => !!v))];
  const [vars, versions, flagged, companies] = await Promise.all([
    supabase.from('bid_variations').select('id, bid_id, name').in('bid_id', ids).neq('status', 'archived').order('sort'),
    versionIds.length
      ? supabase.from('bid_versions').select('id, totals').in('id', versionIds)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from('bid_lines')
      .select('bid_id')
      .in('bid_id', ids)
      .is('removed_at', null)
      .neq('status', 'ok'),
    companyIds.length
      ? supabase.from('companies').select('id, name').in('id', companyIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  for (const r of [vars, versions, flagged, companies]) if (r.error) return fail('Loading proposals', r.error);

  const count = (rows: { bid_id: string }[] | null) => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) m.set(r.bid_id, (m.get(r.bid_id) ?? 0) + 1);
    return m;
  };
  const varsByBid = new Map<string, { id: string; name: string }[]>();
  for (const v of vars.data ?? []) varsByBid.set(v.bid_id, [...(varsByBid.get(v.bid_id) ?? []), v]);
  const flagCount = count(flagged.data);
  const clientById = new Map((companies.data ?? []).map(c => [c.id, c.name]));
  const totalsById = new Map((versions.data ?? []).map(v => [v.id, v.totals]));

  return bids.map(b => {
    const totals = b.current_version_id ? totalsById.get(b.current_version_id) : null;
    const sells = sellsOf(totals);
    const sellOf = new Map(
      ((totals as Partial<Priced> | null)?.variations ?? []).map(v => [v.variationId, v.sellCents])
    );
    const variations = (varsByBid.get(b.id) ?? []).map(v => ({ ...v, sellCents: sellOf.get(v.id) ?? null }));
    return {
      ...b,
      variationCount: variations.length,
      variations,
      minSellCents: sells.length ? Math.min(...sells) : null,
      maxSellCents: sells.length ? Math.max(...sells) : null,
      flagCount: flagCount.get(b.id) ?? 0,
      clientName: b.company_id ? clientById.get(b.company_id) ?? null : null,
    };
  });
}

export async function getBid(bidId: string): Promise<BidDetail> {
  const [bid, variations, documents, lines, versions, messages] = await Promise.all([
    supabase.from('bids').select('*').eq('id', bidId).single(),
    supabase.from('bid_variations').select('*').eq('bid_id', bidId).order('sort'),
    supabase.from('bid_documents').select('*').eq('bid_id', bidId).order('created_at'),
    supabase.from('bid_lines').select('*').eq('bid_id', bidId).is('removed_at', null).order('created_at'),
    supabase.from('bid_versions').select('*').eq('bid_id', bidId).order('number', { ascending: false }),
    supabase.from('bid_messages').select('*').eq('bid_id', bidId).order('created_at'),
  ]);
  for (const r of [bid, variations, documents, lines, versions, messages]) {
    if (r.error) return fail('Loading the proposal', r.error);
  }
  const attachmentIds = [...new Set((documents.data ?? []).map(d => d.attachment_id).filter((a): a is string => !!a))];
  const names = attachmentIds.length
    ? await supabase.from('attachments').select('id, file_name').in('id', attachmentIds)
    : { data: [], error: null };
  if (names.error) return fail('Loading the proposal', names.error);
  return {
    bid: bid.data!,
    variations: variations.data ?? [],
    documents: documents.data ?? [],
    lines: lines.data ?? [],
    versions: versions.data ?? [],
    messages: messages.data ?? [],
    fileNames: Object.fromEntries((names.data ?? []).map(a => [a.id, a.file_name])),
  };
}

export async function createBid(orgId: string, name: string): Promise<Bid> {
  // Same series and counter as legacy proposals; no separate B- series.
  const { number } = await allocateProposalNumber(orgId);

  const { data, error } = await supabase
    .from('bids')
    .insert({ organization_id: orgId, bid_number: number, name })
    .select()
    .single();
  if (error) return fail('Creating the proposal', error);
  return data;
}

/** The function's own message (e.g. the 409 duplicate) lives in the response body. */
export async function functionError(error: { message: string; context?: unknown }): Promise<string> {
  const res = error.context;
  if (res instanceof Response) {
    try {
      const body = await res.json();
      if (typeof body?.error === 'string') return body.error;
    } catch {
      /* fall through to the generic message */
    }
  }
  return error.message;
}

/** Delete an attachment unless a document was saved from it (the server may have committed before the response was lost). */
async function dropIfUnreferenced(attachmentId: string): Promise<void> {
  const { count, error } = await supabase
    .from('bid_documents')
    .select('id', { count: 'exact', head: true })
    .eq('attachment_id', attachmentId);
  // When unsure, keep the file: an orphan is recoverable, a document with no source is not.
  if (error || count) return;
  await deleteAttachment(attachmentId).catch(() => {});
}

export async function uploadBidFiles(
  bid: Pick<Bid, 'id' | 'organization_id'>,
  files: File[],
  variationId?: string
): Promise<UploadResult[]> {
  const results: UploadResult[] = [];
  // One at a time: each ingest can call the model, and parallel calls would hit rate limits.
  for (const file of files) {
    let attachmentId: string | undefined;
    try {
      const attachment = await uploadAttachment({
        organizationId: bid.organization_id,
        entityType: 'bid',
        entityId: bid.id,
        file,
      });
      attachmentId = attachment.id;
      const { data, error } = await supabase.functions.invoke('bid-ingest', {
        body: { bidId: bid.id, attachmentId: attachment.id, variationId },
      });
      if (error) {
        const message = await functionError(error);
        // A retry uploads a fresh copy, so a failed ingest must not leave this one behind.
        await dropIfUnreferenced(attachment.id);
        results.push({ name: file.name, ok: false, error: message });
      } else {
        // A zip of only duplicates saves no document; nothing would reference the file.
        if (!data?.documents?.length) await dropIfUnreferenced(attachment.id);
        results.push({ name: file.name, ok: true, duplicates: data?.duplicates });
      }
    } catch (e) {
      if (attachmentId) await dropIfUnreferenced(attachmentId);
      results.push({ name: file.name, ok: false, error: e instanceof Error ? e.message : 'Upload failed' });
    }
  }
  return results;
}

async function chat<T>(body: Record<string, string>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('bid-chat', { body });
  if (error) throw new Error(await functionError(error));
  return data as T;
}

export const sendChat = (bidId: string, text: string) =>
  chat<{ message: BidMessage }>({ bidId, action: 'message', text }).then(r => r.message);

export const applyProposal = (bidId: string, messageId: string) =>
  chat<{ version: BidVersion }>({ bidId, action: 'apply', messageId }).then(r => r.version);

export const rejectProposal = (bidId: string, messageId: string) =>
  chat<{ ok: true }>({ bidId, action: 'reject', messageId }).then(() => undefined);

export async function updateLine(id: string, patch: BidLinePatch): Promise<void> {
  const { error } = await supabase.from('bid_lines').update(patch).eq('id', id);
  if (error) fail('Saving the line', error);
}

// Only needs_review: a stale screen must not clear a needs_reprice line.
export async function confirmLine(id: string): Promise<void> {
  const { error } = await supabase.from('bid_lines').update({ status: 'ok' }).eq('id', id).eq('status', 'needs_review');
  if (error) fail('Confirming the line', error);
}

// Members can't UPDATE bid_documents directly; these RPCs are the only write path.
export async function acceptDifference(documentId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('accept_bid_document_difference', {
    p_document_id: documentId,
    p_reason: reason,
  });
  if (error) fail('Accepting the difference', error);
}

export async function setDocumentKind(id: string, kind: BidDocument['kind']): Promise<void> {
  const { error } = await supabase.rpc('set_bid_document_kind', { p_document_id: id, p_kind: kind });
  if (error) fail('Changing the file type', error);
}

export type DocCheck = CheckResult & { accepted_by?: string | null };
export const checkOf = (d: BidDocument) => d.check_result as DocCheck | null;
export const docName = (d: BidDocument, names: Record<string, string>) => names[d.attachment_id ?? ''] ?? d.kind;

export async function setBidStatus(bidId: string, status: 'won' | 'lost'): Promise<void> {
  const { data, error } = await supabase.from('bids').update({ status }).eq('id', bidId).select('id');
  if (error) fail('Updating the proposal', error);
  // RLS hides rows it won't update, so no row back means nothing changed.
  if (!data?.length) throw new Error('That proposal was not found.');
}

export async function setBidsStatus(ids: string[], status: string): Promise<void> {
  const { data, error } = await supabase.from('bids').update({ status }).in('id', ids).select('id');
  if (error) fail('Updating proposals', error);
  if ((data?.length ?? 0) < ids.length) throw new Error('Some proposals could not be updated.');
}

/** Variations, lines, documents, versions and messages go with it (ON DELETE CASCADE). */
export async function deleteBids(ids: string[]): Promise<void> {
  const { data, error } = await supabase.from('bids').delete().in('id', ids).select('id');
  if (error) fail('Deleting proposals', error);
  // RLS hides rows a non-admin may not delete: no row back means nothing was deleted.
  if ((data?.length ?? 0) < ids.length) throw new Error('Only an Owner or Admin can delete proposals.');
}

/** Open bids that can't be sent yet, with what stops each one. */
export async function listBidBlockers(orgId: string): Promise<{ bid: Bid; blockers: string[] }[]> {
  const { data: bids, error } = await supabase
    .from('bids')
    .select('*')
    .eq('organization_id', orgId)
    .in('status', ['draft', 'change_order']);
  if (error) return fail('Loading proposals', error);
  if (!bids?.length) return [];
  const ids = bids.map(b => b.id);
  const [docs, lines] = await Promise.all([
    supabase.from('bid_documents').select('bid_id, kind, check_result').in('bid_id', ids).not('check_result', 'is', null),
    supabase.from('bid_lines').select('bid_id, status').in('bid_id', ids).is('removed_at', null).neq('status', 'ok'),
  ]);
  for (const r of [docs, lines]) if (r.error) return fail('Loading proposals', r.error);
  return bids
    .map(bid => ({
      bid,
      blockers: bidBlockers(
        (docs.data ?? []).filter(d => d.bid_id === bid.id).map(d => ({ name: d.kind, check_result: d.check_result as unknown as DocCheck })),
        (lines.data ?? []).filter(l => l.bid_id === bid.id) as { status: LineStatus }[]
      ),
    }))
    .filter(r => r.blockers.length);
}
