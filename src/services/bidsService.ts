/** Quoting-flow proposals: quote files in, lines out. Money is integer cents; sells come from the pricing module, not here. */

import { supabase } from '@/integrations/supabase/client';
import { functionError } from '@/lib/functionError';
import type { Database } from '@/integrations/supabase/types';
import type { CheckResult, LineStatus, Priced } from '@shared/bid/types.ts';
import { bidBlockers } from '@shared/bid/flags.ts';
import { allocateProposalNumber } from '@/services/numberingConfigService';
import { uploadAttachment, deleteAttachment } from '@/services/attachmentsService';
import { QUOTE_FLOW, customerAmbiguityNote } from '@/utils/bidProposalRows';

type Tables = Database['public']['Tables'];
export type Bid = Tables['proposals']['Row'];
export type BidVariation = Tables['proposal_variations']['Row'];
export type BidDocument = Tables['proposal_files']['Row'];
export type BidLine = Tables['proposal_lines']['Row'];
export type BidVersion = Tables['proposal_versions']['Row'];
export type BidMessage = Tables['proposal_messages']['Row'];
export type BidLinePatch = Tables['proposal_lines']['Update'];

export interface BidListRow extends Bid {
  variationCount: number;
  /** Live variations in sort order, each with its sell from the current version. */
  variations: { id: string; name: string; sellCents: number | null }[];
  minSellCents: number | null;
  maxSellCents: number | null;
  flagCount: number;
}

export interface WordingEntry {
  id: string; prompt: string; reply: string | null; failed: boolean; created_at: string; variationId: string | null;
  /** It made a new document. */
  changed: boolean;
  /** Who asked; only they can save its rule. */
  userId?: string | null;
  /** A preference offered for every proposal. */
  rule?: { id: string; text: string; state: string };
}

/** The change order revising a won proposal right now. */
export type OpenChangeOrder = Pick<Tables['change_orders']['Row'], 'id' | 'title' | 'change_order_number' | 'from_version_id'>;

export interface BidDetail {
  bid: Bid;
  changeOrder?: OpenChangeOrder | null;
  /** The job a won proposal became. */
  projectId?: string | null;
  variations: BidVariation[];
  documents: BidDocument[];
  lines: BidLine[];
  versions: BidVersion[];
  messages: BidMessage[];
  /** Requests to the document writer, kept in the AI activity log. */
  wording: WordingEntry[];
  /** attachment id -> file name; documents don't store one (zip members share their zip's). */
  fileNames: Record<string, string>;
  /** attachment id -> where it is stored. */
  filePaths: Record<string, string>;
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
    .from('proposals')
    .select('*')
    .eq('organization_id', orgId)
    .eq('flow', QUOTE_FLOW)
    .order('created_at', { ascending: false });
  if (error) return fail('Loading proposals', error);
  if (!bids?.length) return [];

  const ids = bids.map(b => b.id);
  const versionIds = bids.map(b => b.current_version_id).filter((v): v is string => !!v);

  const [vars, versions, flagged] = await Promise.all([
    supabase.from('proposal_variations').select('id, proposal_id, name').in('proposal_id', ids).neq('status', 'archived').order('sort'),
    versionIds.length
      ? supabase.from('proposal_versions').select('id, totals').in('id', versionIds)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from('proposal_lines')
      .select('proposal_id')
      .in('proposal_id', ids)
      .is('removed_at', null)
      .neq('status', 'ok'),
  ]);
  for (const r of [vars, versions, flagged]) if (r.error) return fail('Loading proposals', r.error);

  const count = (rows: { proposal_id: string }[] | null) => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) m.set(r.proposal_id, (m.get(r.proposal_id) ?? 0) + 1);
    return m;
  };
  const varsByBid = new Map<string, { id: string; name: string }[]>();
  for (const v of vars.data ?? []) varsByBid.set(v.proposal_id, [...(varsByBid.get(v.proposal_id) ?? []), v]);
  const flagCount = count(flagged.data);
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
    };
  });
}

export async function getBid(bidId: string): Promise<BidDetail> {
  const [bid, variations, documents, lines, versions, messages, wording, changeOrder, project] = await Promise.all([
    supabase.from('proposals').select('*').eq('id', bidId).single(),
    supabase.from('proposal_variations').select('*').eq('proposal_id', bidId).order('sort'),
    supabase.from('proposal_files').select('*').eq('proposal_id', bidId).order('created_at'),
    supabase.from('proposal_lines').select('*').eq('proposal_id', bidId).is('removed_at', null).order('created_at').order('line_no').order('id'),
    supabase.from('proposal_versions').select('*').eq('proposal_id', bidId).order('number', { ascending: false }),
    supabase.from('proposal_messages').select('*').eq('proposal_id', bidId).order('created_at'),
    supabase.from('ai_prompts').select('id, prompt, reply, failed, created_at, variation_id, render_id, user_id, ai_actions(id, type, summary, state)').eq('proposal_id', bidId).eq('surface', 'document').order('created_at'),
    // from_version_id: one logged by hand has no version to go back to.
    supabase.from('change_orders').select('id, title, change_order_number, from_version_id').eq('proposal_id', bidId).eq('status', 'open').not('from_version_id', 'is', null).limit(1).maybeSingle(),
    supabase.from('projects').select('id').eq('proposal_id', bidId).limit(1).maybeSingle(),
  ]);
  for (const r of [bid, variations, documents, lines, versions, messages, wording, changeOrder, project]) {
    if (r.error) return fail('Loading the proposal', r.error);
  }
  const attachmentIds = [...new Set((documents.data ?? []).map(d => d.attachment_id).filter((a): a is string => !!a))];
  const names = attachmentIds.length
    ? await supabase.from('attachments').select('id, file_name, file_path').in('id', attachmentIds)
    : { data: [], error: null };
  if (names.error) return fail('Loading the proposal', names.error);
  return {
    bid: bid.data!,
    changeOrder: changeOrder.data,
    projectId: project.data?.id ?? null,
    variations: variations.data ?? [],
    documents: documents.data ?? [],
    lines: lines.data ?? [],
    versions: versions.data ?? [],
    messages: messages.data ?? [],
    wording: (wording.data ?? []).map(({ variation_id, render_id, user_id, ai_actions, ...w }) => {
      const a = ai_actions.find(x => x.type === 'remember_rule');
      return { ...w, variationId: variation_id, changed: !!render_id, userId: user_id, ...(a ? { rule: { id: a.id, text: a.summary, state: a.state } } : {}) };
    }),
    fileNames: Object.fromEntries((names.data ?? []).map(a => [a.id, a.file_name])),
    filePaths: Object.fromEntries((names.data ?? []).map(a => [a.id, a.file_path])),
  };
}

/** Typed customer details; find_or_create_customer turns them into CRM contact/company rows. */
export interface CustomerInput { name?: string | null; email?: string | null; company?: string | null }

export async function findOrCreateCustomer(orgId: string, c: CustomerInput) {
  const { data, error } = await supabase.rpc('find_or_create_customer', {
    p_org: orgId, p_name: c.name ?? undefined, p_email: c.email ?? undefined, p_company: c.company ?? undefined,
  });
  if (error) return fail('Saving the customer', error);
  // OUT params come back as one untyped record.
  type Row = { contact_id: string | null; company_id: string | null; ambiguous: boolean; matches: number };
  const row = (Array.isArray(data) ? data[0] : data) as Row | null;
  return {
    refs: { contact_id: row?.contact_id ?? null, company_id: row?.company_id ?? null },
    note: row?.ambiguous ? customerAmbiguityNote(c.name ?? '', row.matches ?? 2) : undefined,
  };
}

/** customerNote is set when the typed customer was ambiguous; show it to the dealer. */
export type CreatedBid = Bid & { customerNote?: string };

export async function createBid(orgId: string, name: string, customer?: CustomerInput): Promise<CreatedBid> {
  // Local session read, not getUser's auth-server round trip: the insert policy checks created_by anyway.
  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user;
  if (!user) throw new Error('Sign in again to start a proposal.');
  const found = customer && (customer.name || customer.email || customer.company)
    ? await findOrCreateCustomer(orgId, customer)
    : undefined;
  // Same series and counter as legacy proposals; no separate B- series.
  const { number } = await allocateProposalNumber(orgId);

  const { data, error } = await supabase
    .from('proposals')
    .insert({
      organization_id: orgId, proposal_number: number, project_name: name, flow: QUOTE_FLOW,
      // The insert policy requires created_by = the caller; is_complete keeps the legacy "unfinished" badge off.
      created_by: user.id, status: 'Draft', is_complete: true,
      // The typed names show even if no CRM row got linked; a linked contact/company overwrites them by trigger.
      client_name: customer?.name?.trim() || null, client_company: customer?.company?.trim() || null, ...found?.refs,
    })
    .select()
    .single();
  if (error) return fail('Creating the proposal', error);
  return { ...data, customerNote: found?.note };
}

/** Delete an attachment unless a document was saved from it (the server may have committed before the response was lost). */
async function dropIfUnreferenced(attachmentId: string): Promise<void> {
  const { count, error } = await supabase
    .from('proposal_files')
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
  // proposals.organization_id is nullable for legacy rows; quoting-flow rows always have one.
  const orgId = bid.organization_id;
  if (!orgId) throw new Error('This proposal has no organization.');
  // One at a time: each ingest can call the model, and parallel calls would hit rate limits.
  for (const file of files) {
    let attachmentId: string | undefined;
    try {
      const attachment = await uploadAttachment({
        organizationId: orgId,
        entityType: 'proposal',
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

async function chat<T>(body: Record<string, string | undefined>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('bid-chat', { body });
  if (error) throw new Error(await functionError(error));
  return data as T;
}

/** variationId: the one on screen, which is the one a change applies to. `wording`: send the same words to the document writer. */
export const sendChat = (bidId: string, text: string, variationId?: string) =>
  chat<{ message: BidMessage } | { wording: true }>({ bidId, action: 'message', text, variationId });

export const applyProposal = (bidId: string, messageId: string) =>
  chat<{ version: BidVersion }>({ bidId, action: 'apply', messageId }).then(r => r.version);

export const rejectProposal = (bidId: string, messageId: string) =>
  chat<{ ok: true }>({ bidId, action: 'reject', messageId }).then(() => undefined);

export async function updateLine(id: string, patch: BidLinePatch): Promise<void> {
  const { error } = await supabase.from('proposal_lines').update(patch).eq('id', id);
  if (error) fail('Saving the line', error);
}

// Only needs_review: a stale screen must not clear a needs_reprice line.
export async function confirmLine(id: string): Promise<void> {
  const { error } = await supabase.from('proposal_lines').update({ status: 'ok' }).eq('id', id).eq('status', 'needs_review');
  if (error) fail('Confirming the line', error);
}

// Members can't UPDATE proposal_files directly; these RPCs are the only write path.
export async function acceptDifference(documentId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('accept_proposal_file_difference', {
    p_document_id: documentId,
    p_reason: reason,
  });
  if (error) fail('Accepting the difference', error);
}

export type DocCheck = CheckResult & { accepted_by?: string | null };
export const checkOf = (d: BidDocument) => d.check_result as DocCheck | null;
export const docName = (d: BidDocument, names: Record<string, string>) => names[d.attachment_id ?? ''] ?? d.kind;

export async function setBidStatus(bidId: string, status: 'Draft' | 'Submitted' | 'On-Hold' | 'Won' | 'Rejected', wonVariationId?: string): Promise<void> {
  const { data, error } = await supabase.from('proposals').update({ status, ...(wonVariationId ? { won_variation_id: wonVariationId } : {}) }).eq('id', bidId).select('id');
  if (error) fail('Updating the proposal', error);
  // RLS hides rows it won't update, so no row back means nothing changed.
  if (!data?.length) throw new Error('That proposal was not found.');
}

export async function startChangeOrder(proposalId: string, title: string, requestedBy: string): Promise<void> {
  const { error } = await supabase.rpc('start_change_order', { p_proposal: proposalId, p_title: title, p_requested_by: requestedBy });
  if (error) throw new Error(error.message);
}

/** versionId: the price on screen, so a teammate's newer one is never approved unseen. */
export async function finishChangeOrder(id: string, approved: boolean, versionId: string | null): Promise<void> {
  const { error } = await supabase.rpc('finish_change_order', { p_id: id, p_approved: approved, p_version: versionId });
  if (error) throw new Error(error.message);
}

const DRAFT_DETAILS = 'proposal_number, project_name, due_date, job_location, client_name, client_company';

/** Edits a draft's details (not its pricing). Returns them before and after; blank fields are left as they are. */
export async function editDraftBid(
  orgId: string, bidId: string, edit: { project_name?: string; due_date?: string; job_location?: string; customer?: CustomerInput }
) {
  const draft = () => supabase.from('proposals').select(DRAFT_DETAILS).eq('id', bidId).eq('flow', QUOTE_FLOW).eq('status', 'Draft').maybeSingle();
  const { data: before, error } = await draft();
  if (error) return fail('Loading the proposal', error);
  if (!before) throw new Error('Only draft proposals can be edited.');
  const c = edit.customer;
  const found = c && (c.name || c.email || c.company) ? await findOrCreateCustomer(orgId, c) : undefined;
  const { data: after, error: saveError } = await supabase.from('proposals')
    .update({
      ...(edit.project_name && { project_name: edit.project_name }), ...(edit.due_date && { due_date: edit.due_date }), ...(edit.job_location && { job_location: edit.job_location }),
      // A trigger copies the linked contact's and company's names onto the proposal.
      ...(found?.refs.contact_id && { contact_id: found.refs.contact_id }), ...(found?.refs.company_id && { company_id: found.refs.company_id }),
    })
    // Checked again here: it may have been sent since the card was drawn.
    .eq('id', bidId).eq('flow', QUOTE_FLOW).eq('status', 'Draft').select(DRAFT_DETAILS).maybeSingle();
  if (saveError) return fail('Updating the proposal', saveError);
  if (!after) throw new Error('Only draft proposals can be edited.');
  return { before, after, note: found?.note };
}

/** Open bids that can't be sent yet, with what stops each one. */
export async function listBidBlockers(orgId: string): Promise<{ bid: Bid; blockers: string[] }[]> {
  const { data: bids, error } = await supabase
    .from('proposals')
    .select('*')
    .eq('organization_id', orgId)
    .eq('flow', QUOTE_FLOW)
    .eq('status', 'Draft');
  if (error) return fail('Loading proposals', error);
  if (!bids?.length) return [];
  const ids = bids.map(b => b.id);
  const [docs, lines] = await Promise.all([
    supabase.from('proposal_files').select('id, proposal_id, kind, status, check_result').in('proposal_id', ids),
    // All live lines: a quote document with none of its own couldn't be read.
    supabase.from('proposal_lines').select('proposal_id, status, source_document_id').in('proposal_id', ids).is('removed_at', null),
  ]);
  for (const r of [docs, lines]) if (r.error) return fail('Loading proposals', r.error);
  return bids
    .map(bid => ({
      bid,
      blockers: bidBlockers(
        (docs.data ?? []).filter(d => d.proposal_id === bid.id).map(d => ({ ...d, name: d.kind, check_result: d.check_result as unknown as DocCheck | null })),
        (lines.data ?? []).filter(l => l.proposal_id === bid.id).map(l => ({ ...l, status: l.status as LineStatus }))
      ),
    }))
    .filter(r => r.blockers.length);
}

// The function's own message (e.g. the 409 duplicate) lives in the response body.
export { functionError };
