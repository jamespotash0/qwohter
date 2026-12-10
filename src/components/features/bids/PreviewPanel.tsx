/** The proposal as the customer gets it. Click a part to say in the chat what should change there. */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useBid } from '@/hooks/queries/useBids';
import { docKeys, type useProposalDocument } from '@/hooks/queries/useProposalDocument';
import type { Bid } from '@/services/bidsService';
import { printDocument } from '@shared/proposal-engine/print.ts';
import { DocumentFrame } from './DocumentFrame';
import { DocumentNotice } from './DocumentNotice';
import { GENERIC_ERROR, STYLE_LEAD, docState, isBehind, isEditable, type Block } from './documentState';
import { OpenedWatch } from './OpenedWatch';
import { blockTexts, pending } from './docReview';
import { toUserMessage } from '@/lib/userMessage';

interface Props {
  /** The proposal's status, or Draft while a change order is open on a won one. */
  status: string;
  bid: Bid;
  doc: ReturnType<typeof useProposalDocument>;
  variationId: string | undefined;
  versionId: string | null | undefined;
  versions: { id: string; number: number }[];
  hasLines: boolean;
  priced: boolean;
  /** Nothing is over the preview; only then does it count as looked at. */
  active: boolean;
  /** The part the next message is about. */
  part: Block | null;
  blocks: Block[];
  onPart: (b: Block | null) => void;
  onBlocks: (b: Block[]) => void;
  /** Puts the cursor in the message box. */
  onAsk: () => void;
}

// Fills the pane in white: the cream behind it is for the document page only.
const Message = ({ children }: { children: ReactNode }) => (
  <div className="flex-1 bg-[var(--content-bg)]">
    <div className="mx-auto max-w-md space-y-4 px-4 py-16 text-center text-sm text-[var(--content-muted-text)]">{children}</div>
  </div>
);

export function PreviewPanel({ status, bid, doc, variationId, versionId, versions, hasLines, priced, active, part, blocks, onPart, onBlocks, onAsk }: Props) {
  const qc = useQueryClient();
  const { styleSaved, saved, view, signed, outcome, savedError, slot, run, tried, review } = doc;
  const [, setParams] = useSearchParams();
  const { data: detail } = useBid(bid.id);
  const [now, setNow] = useState(Date.now());
  const vid = variationId ?? '';
  // One request per proposal: it may be for another variation than the one showing.
  const running = !!slot;
  const runningHere = slot?.variationId === vid;
  const editable = isEditable(status);
  const state = docState({ priced, status, styleSaved, saved, running: runningHere, failed: !!outcome?.error, tried });
  const seconds = slot ? Math.max(0, Math.floor((now - slot.since) / 1000)) : 0;

  // A change can remove the part that was picked; never send an id the list no longer shows.
  useEffect(() => { if (part && blocks.length && !blocks.some(b => b.id === part.id)) onPart(null); }, [blocks, part, onPart]);
  useEffect(() => {
    if (!slot) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [slot]);

  const title = `${bid.proposal_number ?? 'Proposal'} ${bid.project_name ?? ''}`.trim();
  const html = useMemo(
    () => (saved ? printDocument(saved.html, title, { acceptedFor: [bid.client_company, bid.client_name].find(n => n?.trim()) ?? undefined }) : ''),
    [saved?.html, title, bid.client_company, bid.client_name] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const number = (id: string | null | undefined) => versions.find(v => v.id === id)?.number;
  // The AI's last edit, part by part, until each is kept or undone.
  const changes = useMemo(
    () => (review && saved?.renderId === review.renderId ? pending(review, blockTexts(saved.html)) : []),
    [review, saved?.renderId, saved?.html] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const reviewKey = docKeys.review(bid.id, vid);
  const keep = (ids: string[] | 'all') => qc.setQueryData(reviewKey, ids === 'all' || !review ? null : { ...review, kept: [...review.kept, ...ids] });
  const undo = (ids: string[]) => review && void run({ revert: { renderId: review.baseRenderId, blockIds: ids } });
  const onReview = (action: 'keep' | 'undo', id: string) => (action === 'keep' ? keep([id]) : undo([id]));
  const onEdit = (id: string, edited: { before: string; after: string }[] | null) => {
    if (edited) return void run({ edit: { blockId: id, changes: edited } });
    qc.setQueryData(docKeys.outcome(bid.id, vid), { error: { text: "That edit couldn't be saved. Try again, or ask for it in the chat.", style: false, fresh: false } });
  };
  const behind = editable && isBehind(saved, versionId);
  const nameOf = (id: string) => {
    const list = (detail?.variations ?? []).filter(v => v.status !== 'archived');
    const i = list.findIndex(v => v.id === id);
    return i < 0 ? 'another variation' : `${bid.proposal_number}.${i + 1} ${list[i]!.name}`;
  };

  if (savedError) return <Message><p className="text-red-600">Could not load the document: {toUserMessage(savedError.message)}</p></Message>;
  if (view?.kind === 'elsewhere') {
    return (
      <Message>
        <p>The customer signed {nameOf(view.variationId)}, not this one.</p>
        <Button size="sm" variant="outline" className="h-10" onClick={() => setParams(p => { const n = new URLSearchParams(p); n.set('variation', view.variationId); return n; }, { replace: true })}>Show the signed document</Button>
      </Message>
    );
  }
  if (state === 'unpriced') {
    if (!editable) return <Message>No document was saved for this proposal.</Message>;
    return hasLines
      ? <Message><p>Your proposal shows here once it has a price.</p><Button size="sm" className="h-10" onClick={onAsk}>Price it in the chat</Button></Message>
      : <Message><p>Your proposal shows here. Tell the AI about the job in the chat to get started.</p></Message>;
  }
  if (state === 'loading') return <Message>Loading…</Message>;
  if (state === 'no-style') {
    return (
      <Message>
        <p>Set up your proposal style first. The document is written from it.</p>
        <Button asChild size="sm" className="h-10"><Link to="/knowledge/proposal-style">Open Proposal Style</Link></Button>
      </Message>
    );
  }
  if (state === 'none') return <Message>No document was saved for this proposal.</Message>;
  if (state === 'generating') {
    return (
      <Message>
        <p role="status">{running && !runningHere ? "Waiting for another variation's document to finish. Yours starts next." : `Writing your document. A first draft takes 10 seconds to a minute. ${seconds} s`}</p>
      </Message>
    );
  }
  if (state === 'error') {
    return (
      <Message>
        <p className="text-red-600" role="alert">{(outcome?.error ?? GENERIC_ERROR).text}</p>
        {outcome?.error?.style && <p>{STYLE_LEAD}<Link to="/knowledge/proposal-style" className="underline">Knowledge → Proposal Style</Link>.</p>}
        <Button size="sm" className="h-10" onClick={() => run()} disabled={running}>Retry</Button>
      </Message>
    );
  }

  const failed = behind && !running && !!outcome?.error;
  const line = !editable
    ? view?.kind === 'signed' ? `This is the document ${signed?.clientName || 'your customer'} signed.` : 'This proposal is closed. The document can no longer be changed.'
    : runningHere ? `Updating the document. ${seconds} s`
      : failed ? `This document still shows version ${number(saved?.proposalVersionId) ?? 'an earlier price'}. Version ${number(versionId) ?? ''} couldn't be written.`
        : behind ? 'A newer price has been applied. This document is about to be updated.'
          : status === 'Submitted' ? 'Changes here reach your customer when you send again.' : null;

  return (
    <>
      {line && (
        <div role="status" className={`flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2 text-sm ${failed ? 'bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200' : 'bg-[var(--content-bg)] text-[var(--content-muted-text)]'}`}>
          <span>{line}</span>
          {failed && <Button size="sm" variant="outline" className="h-8" onClick={() => run()}>Retry</Button>}
        </div>
      )}
      {outcome && (outcome.note !== undefined || outcome.error !== undefined || !!outcome.changes?.length) && (
        <div className="bg-[var(--content-bg)]">
          <DocumentNotice outcome={outcome} busy={running} onDismiss={() => qc.setQueryData(docKeys.outcome(bid.id, vid), {})} onFresh={() => run({ redraft: true })} />
        </div>
      )}
      {editable && changes.length > 0 && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--content-bg)] px-4 py-2 text-sm">
          <span>The AI changed {changes.length === 1 ? '1 part' : `${changes.length} parts`}. Keep or undo each one in the document.</span>
          <span className="flex gap-2">
            <Button size="sm" variant="outline" className="h-8" disabled={running} onClick={() => undo(changes.map(c => c.id))}>Undo all</Button>
            <Button size="sm" className="h-8" disabled={running} onClick={() => keep('all')}>Keep all</Button>
          </span>
        </div>
      )}
      {editable && !changes.length && !running && <p className="bg-[var(--content-bg)] px-4 py-2 text-xs text-[var(--content-muted-text)]">Double-click any text to edit it. Amounts come from the price.</p>}
      <OpenedWatch variationId={vid} renderId={saved?.renderId ?? ''} html={html} active={active && !!saved}>
        <div className="mx-auto w-full max-w-[816px]">
          <DocumentFrame
            html={html}
            title={`Proposal ${title}`}
            selected={part?.id ?? null}
            readOnly={!editable || running}
            onSelect={id => onPart(blocks.find(b => b.id === id) ?? null)}
            onBlocks={onBlocks}
            onEnter={onAsk}
            canEdit={id => blocks.find(b => b.id === id)?.kind === 'text'}
            onEdit={onEdit}
            review={editable ? changes : []}
            onReview={onReview}
          />
        </div>
      </OpenedWatch>
    </>
  );
}
