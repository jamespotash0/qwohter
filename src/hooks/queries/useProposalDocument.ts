/** The document for one quote. Replies are stored under the quote they were written for, so a slow reply can never show under another name. */

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { bidKeys } from '@/hooks/queries/useBids';
import { EngineError, fetchSavedDocument, fetchSigned, fetchStyleSaved, requestDocument } from '@/services/proposalDocumentService';
import { autoTried, holdSlot, slotFor, subscribeSlot } from '@/services/documentSlot';
import {
  GENERIC_ERROR, explainError, isEditable, needsRefresh, shouldAutoGenerate, signedView, type Outcome, type SavedDocument, type Signed,
} from '@/components/features/bids/documentState';
import { blockTexts, type Review } from '@/components/features/bids/docReview';

type Args = Parameters<typeof requestDocument>[0];
export type RunResult = 'ok' | 'declined' | 'failed' | 'busy';

// Everything under 'document' stays out of browser storage and out of the refresh after a write.
export const docKeys = {
  saved: (proposalId: string, variationId: string, renderId = '') => [...bidKeys.detail(proposalId), 'document', variationId, renderId] as const,
  outcome: (proposalId: string, variationId: string) => [...bidKeys.detail(proposalId), 'document', 'outcome', variationId] as const,
  signed: (proposalId: string) => [...bidKeys.detail(proposalId), 'document-signed'] as const,
  style: (orgId: string) => ['proposal-style-saved', orgId] as const,
  /** The AI edit waiting for Keep or Undo; in memory only, so a reload counts as kept. */
  review: (proposalId: string, variationId: string) => [...bidKeys.detail(proposalId), 'document', 'review', variationId] as const,
};

function explain(e: unknown) {
  // A technical 502 is no use to a dealer; the other messages are written for them.
  if (e instanceof EngineError && e.status !== 502) return explainError(e.status, e.message);
  return GENERIC_ERROR;
}

/** Writes, edits or refreshes a quote's document, one request at a time per proposal. It runs to the end even if the tab is closed. */
export async function writeDocument(qc: QueryClient, args: Args): Promise<RunResult> {
  const { proposalId, variationId } = args;
  // A refresh that finds one running has nothing to add; the dealer's own words wait their turn.
  if (slotFor(proposalId) && !args.instruction && !args.edit && !args.revert) return 'busy';
  return holdSlot(proposalId, variationId, async () => {
    const beforeDoc = qc.getQueryData<SavedDocument | null>(docKeys.saved(proposalId, variationId));
    const before = beforeDoc?.renderId;
    const store = async (reply: SavedDocument) => {
      // Under the quote the engine answered for, and a read that started earlier must not put the old document back.
      await qc.cancelQueries({ queryKey: docKeys.saved(proposalId, reply.variationId) });
      qc.setQueryData(docKeys.saved(proposalId, reply.variationId), reply);
    };
    try {
      const first = await requestDocument(args);
      await store(first);
      let last = first;
      // The price moved while this was written: one free refresh, never a loop.
      if (needsRefresh(first, false)) { last = await requestDocument({ proposalId, variationId }); await store(last); }
      const reviewKey = docKeys.review(proposalId, variationId);
      const review = qc.getQueryData<Review | null>(reviewKey);
      if (args.instruction && beforeDoc && first.source === 'patch' && last.renderId !== before) {
        qc.setQueryData<Review>(reviewKey, { baseRenderId: beforeDoc.renderId, baseBlocks: blockTexts(beforeDoc.html), renderId: last.renderId, kept: [] });
      } else if (review && args.revert) qc.setQueryData<Review>(reviewKey, { ...review, renderId: last.renderId });
      else if (review && last.renderId !== review.renderId) qc.setQueryData(reviewKey, null);
      const changes = last.lockedChanges?.length ? last.lockedChanges : first.lockedChanges;
      const note = last.note ?? first.note;
      const declined = !!args.instruction && !!note && last.renderId === before;
      qc.setQueryData<Outcome>(docKeys.outcome(proposalId, variationId), { declined, note, changes: changes?.length ? changes : undefined });
      void qc.invalidateQueries({ queryKey: bidKeys.detail(proposalId), predicate: q => q.queryKey[3] !== 'document' });
      return declined ? 'declined' : 'ok';
    } catch (e) {
      qc.setQueryData<Outcome>(docKeys.outcome(proposalId, variationId), { error: explain(e) });
      return 'failed';
    }
  });
}

interface Options {
  proposalId: string;
  variationId: string | undefined;
  orgId: string;
  status: string;
  priced: boolean;
  versionId: string | null | undefined;
  /** The tab is showing; nothing is written until someone opens it. */
  active: boolean;
}

export function useProposalDocument({ proposalId, variationId, orgId, status, priced, versionId, active }: Options) {
  const qc = useQueryClient();
  const style = useQuery({ queryKey: docKeys.style(orgId), queryFn: () => fetchStyleSaved(orgId), staleTime: 30_000 });
  // A locked proposal shows what was signed, so it asks which render that was before reading any document.
  const locked = !isEditable(status);
  const signed = useQuery<Signed | null>({ queryKey: docKeys.signed(proposalId), enabled: locked, staleTime: 15_000, queryFn: () => fetchSigned(proposalId) });
  const view = signed.data !== undefined || !locked ? signedView(status, signed.data ?? null, variationId ?? '', versionId) : undefined;
  const renderId = view?.kind === 'signed' ? view.renderId : undefined;
  // A discarded change order leaves a newer document behind; a locked proposal shows the one for the version in force.
  const inForce = locked && !renderId ? versionId ?? undefined : undefined;
  const saved = useQuery<SavedDocument | null>({
    queryKey: docKeys.saved(proposalId, variationId ?? '', renderId ?? inForce),
    enabled: !!variationId && !!view && view.kind !== 'elsewhere',
    staleTime: 15_000,
    queryFn: () => fetchSavedDocument(proposalId, variationId!, orgId, renderId, inForce),
  });
  const shown = view?.kind === 'elsewhere' ? null : view ? saved.data : undefined;
  const outcome = useQuery<Outcome | null>({ queryKey: docKeys.outcome(proposalId, variationId ?? ''), queryFn: () => null, enabled: false, staleTime: Infinity });
  const review = useQuery<Review | null>({ queryKey: docKeys.review(proposalId, variationId ?? ''), queryFn: () => null, enabled: false, staleTime: Infinity });
  const slot = useSyncExternalStore(subscribeSlot, () => slotFor(proposalId));

  const run = useCallback(
    (args: Omit<Args, 'proposalId' | 'variationId'> = {}) => (variationId ? writeDocument(qc, { proposalId, variationId, ...args }) : Promise.resolve('busy' as const)),
    [qc, proposalId, variationId]
  );

  // Starts by itself when the slot frees up, if this quote is still the one showing; marked as tried only when it starts.
  useEffect(() => {
    if (!active || !variationId) return;
    const input = { priced, status, styleSaved: style.data, saved: shown, running: !!slot, failed: false, versionId };
    if (!shouldAutoGenerate(input, variationId, autoTried)) return;
    // The slot may have been taken since this render; wait for it. Nothing else can take it before `run` below, so tried means started.
    if (slotFor(proposalId)) return;
    const key = `${variationId}:${versionId}`;
    autoTried.add(key);
    qc.setQueryData<Outcome>(docKeys.outcome(proposalId, variationId), {});
    void run({});
  }, [active, variationId, priced, status, versionId, style.data, shown, slot, qc, proposalId, run]);

  return {
    styleSaved: style.data, saved: shown, view, signed: signed.data, outcome: outcome.data ?? undefined, review: review.data ?? undefined,
    savedError: saved.error ?? style.error ?? signed.error,
    /** What is being written for this proposal, if anything: it may be for another quote. */
    slot, run,
    /** An automatic write already started for this quote and version, so the tab must not say "writing" when nothing runs. */
    tried: !!variationId && autoTried.has(`${variationId}:${versionId}`),
  };
}
