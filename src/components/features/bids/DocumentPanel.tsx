/** The Document tab: the finished proposal as the customer gets it. Click a part, say what to change. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useBid } from '@/hooks/queries/useBids';
import { Button } from '@/components/ui/button';
import { useQueryClient } from '@tanstack/react-query';
import { docKeys, useProposalDocument } from '@/hooks/queries/useProposalDocument';
import type { Bid } from '@/services/bidsService';
import { printDocument } from '@shared/proposal-engine/print.ts';
import { DocumentEditBar } from './DocumentEditBar';
import { DocumentFrame } from './DocumentFrame';
import { OpenedWatch } from './OpenedWatch';
import { DocumentNotice } from './DocumentNotice';
import { docState, GENERIC_ERROR, STYLE_LEAD, isBehind, isEditable, liveSelection, type Block } from './documentState';

interface Props {
  bid: Bid;
  variationId: string | undefined;
  versionId: string | null | undefined;
  versions: { id: string; number: number }[];
  priced: boolean;
  unapplied: boolean;
  /** The tab is showing; the document is only written once someone opens it. */
  active: boolean;
}

const Message = ({ children }: { children: React.ReactNode }) => <div className="space-y-3 px-4 py-8 text-sm text-[var(--content-muted-text)] md:px-6">{children}</div>;

export function DocumentPanel({ bid, variationId, versionId, versions, priced, unapplied, active }: Props) {
  const qc = useQueryClient();
  const status = bid.status ?? 'Draft';
  const { styleSaved, saved, view, signed, outcome, savedError, slot, run, tried } = useProposalDocument({
    proposalId: bid.id, variationId, orgId: bid.organization_id ?? '', status, priced, versionId, active,
  });
  const [, setParams] = useSearchParams();
  const { data: detail } = useBid(bid.id);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [now, setNow] = useState(Date.now());
  const field = useRef<HTMLTextAreaElement>(null);
  const vid = variationId ?? '';
  // One request per proposal: it may be for another quote than the one showing.
  const running = !!slot;
  const runningHere = slot?.variationId === vid;
  const editable = isEditable(status);
  const state = docState({ priced, status, styleSaved, saved, running: runningHere, failed: !!outcome?.error, tried });
  const seconds = slot ? Math.max(0, Math.floor((now - slot.since) / 1000)) : 0;

  useEffect(() => setSelected(null), [vid]);
  // A change can remove the part that was picked; never send an id the list no longer shows.
  useEffect(() => { if (selected && blocks.length && liveSelection(selected, blocks) === null) setSelected(null); }, [blocks, selected]);
  useEffect(() => {
    if (!slot) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [slot]);

  async function send(args: { instruction?: string; redraft?: boolean }) {
    const result = await run({ ...args, selectionBlockId: args.instruction ? liveSelection(selected, blocks) : null });
    if (result === 'ok' && args.instruction) setTexts(t => ({ ...t, [vid]: '' }));
  }

  const title = `${bid.proposal_number ?? 'Proposal'} ${bid.project_name ?? ''}`.trim();
  const html = useMemo(
    () => (saved ? printDocument(saved.html, title, { acceptedFor: [bid.client_company, bid.client_name].find(n => n?.trim()) ?? undefined }) : ''),
    [saved?.html, title, bid.client_company, bid.client_name]
  );
  const shown = versions.find(v => v.id === saved?.proposalVersionId)?.number;
  const progress = !runningHere && running && !saved
    ? "Waiting for another quote's document to finish. Yours starts next."
    : !saved ? `Writing your document. A first draft takes 10 seconds to a minute. ${seconds} s` : `Making the change. ${seconds} s`;
  const lockedLine = editable ? null : view?.kind === 'signed' ? `This is the document ${signed?.clientName ? `${signed.clientName} ` : 'your customer '}signed. It can no longer be changed.` : 'This proposal is closed. The document can no longer be changed.';
  const quoteName = (id: string) => {
    const list = (detail?.variations ?? []).filter(v => v.status !== 'archived');
    const i = list.findIndex(v => v.id === id);
    return i < 0 ? 'another quote' : `${list.length > 1 ? `${bid.proposal_number}.${i + 1} ` : ''}${list[i]!.name}`.trim();
  };

  if (savedError) return <Message><p className="text-red-600">Could not load the document: {savedError.message}</p></Message>;
  if (view?.kind === 'elsewhere') {
    return (
      <Message>
        <p>The customer signed {quoteName(view.variationId)}, not this quote.</p>
        <Button size="sm" variant="outline" onClick={() => setParams(p => { const n = new URLSearchParams(p); n.set('variation', view.variationId); return n; }, { replace: true })}>Show the signed document</Button>
      </Message>
    );
  }
  if (state === 'loading') return <Message>Loading…</Message>;
  if (state === 'unpriced') return <Message>Nothing to show yet. Apply a price in the chat and the document appears here.</Message>;
  if (state === 'no-style') {
    return (
      <Message>
        <p>Set up your proposal style first. The document is written from it.</p>
        <Button asChild size="sm"><Link to="/knowledge/proposal-style">Open Knowledge → Proposal Style</Link></Button>
      </Message>
    );
  }
  if (state === 'none') return <Message>No document was saved for this proposal.</Message>;
  if (state === 'generating' && !saved) return <Message><p role="status">{progress}</p></Message>;
  if (state === 'error' && !saved) {
    return (
      <Message>
        <p className="text-red-600" role="alert">{(outcome?.error ?? GENERIC_ERROR).text}</p>
        {outcome?.error?.style && <p>{STYLE_LEAD}<Link to="/knowledge/proposal-style" className="underline">Knowledge → Proposal Style</Link>.</p>}
        <Button size="sm" onClick={() => run()} disabled={running}>Retry</Button>
      </Message>
    );
  }

  return (
    <div className="flex flex-col lg:h-full lg:min-h-0">
      <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {runningHere && <p className="border-b border-[var(--line)] px-4 py-2 text-sm text-[var(--content-muted-text)] md:px-6" role="status">{progress}</p>}
        {outcome && (outcome.note !== undefined || outcome.error !== undefined || !!outcome.changes?.length) && (
          <DocumentNotice outcome={outcome} busy={running} onDismiss={() => qc.setQueryData(docKeys.outcome(bid.id, vid), {})} onFresh={() => send({ redraft: true })} />
        )}
        <p className="px-4 pt-3 text-xs tabular-nums text-[var(--content-muted-text)] md:px-6">
          {lockedLine ?? (shown ? `Shows version ${shown}.` : 'Shows an earlier version.')}
          {isBehind(saved, versionId) && editable && !running && ' A newer price has been applied.'}
          {bid.status === 'Submitted' && ' Changes here reach your customer when you send again.'}
          {unapplied && editable && " Changes since aren't applied yet. Apply a price in the chat to include them."}
        </p>
        <OpenedWatch variationId={vid} renderId={saved?.renderId ?? ''} html={html} active={active && !!saved}>
          <DocumentFrame
            html={html}
            title={`Proposal ${title}`}
            selected={selected}
            readOnly={!editable || running}
            onSelect={setSelected}
            onBlocks={setBlocks}
            onEnter={() => field.current?.focus()}
          />
        </OpenedWatch>
      </div>
      {editable && (
        <DocumentEditBar
          ref={field}
          blocks={blocks}
          selected={selected}
          onSelect={setSelected}
          text={texts[vid] ?? ''}
          onText={t => setTexts(x => ({ ...x, [vid]: t }))}
          busy={running}
          onSend={() => send({ instruction: texts[vid] })}
        />
      )}
    </div>
  );
}
