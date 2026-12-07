/** The Document tab: the finished proposal as the customer gets it. Click a part, say what to change. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useBid } from '@/hooks/queries/useBids';
import { Button } from '@/components/ui/button';
import { useProposalDocument } from '@/hooks/queries/useProposalDocument';
import { EngineError } from '@/services/proposalDocumentService';
import type { Bid } from '@/services/bidsService';
import { printDocument } from '@shared/proposal-engine/print.ts';
import { DocumentEditBar } from './DocumentEditBar';
import { DocumentFrame } from './DocumentFrame';
import { DocumentNotice, type Outcome } from './DocumentNotice';
import { docState, STYLE_LEAD, explainError, isBehind, isEditable, needsRefresh, shouldAutoGenerate, type Block } from './documentState';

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

function explain(e: unknown) {
  // A technical 502 is no use to a dealer; the other messages are written for them.
  if (e instanceof EngineError && e.status !== 502) return explainError(e.status, e.message);
  return { text: 'The document could not be written right now. Try again.', style: false, fresh: false };
}

export function DocumentPanel({ bid, variationId, versionId, versions, priced, unapplied, active }: Props) {
  const { styleSaved, saved, view, signed, savedError, write } = useProposalDocument(bid.id, variationId, bid.organization_id ?? '', bid.status ?? 'Draft');
  const [, setParams] = useSearchParams();
  const { data: detail } = useBid(bid.id);
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [seconds, setSeconds] = useState(0);
  const tried = useRef(new Set<string>());
  const field = useRef<HTMLTextAreaElement>(null);
  const vid = variationId ?? '';
  const outcome = outcomes[vid];
  const running = write.isPending;
  const runningHere = running && write.variables?.variationId === vid;
  const editable = isEditable(bid.status ?? 'Draft');
  const input = { priced, status: bid.status ?? 'Draft', styleSaved, saved, running: runningHere, failed: !!outcome?.error, versionId };
  const state = docState(input);

  useEffect(() => setSelected(null), [vid]);
  useEffect(() => {
    if (!running) return setSeconds(0);
    const t = setInterval(() => setSeconds(s => s + 1), 1000);
    return () => clearInterval(t);
  }, [running]);

  async function run(args: { instruction?: string; selectionBlockId?: string | null; redraft?: boolean }, refreshed = false) {
    const target = vid;
    try {
      const reply = await write.mutateAsync({ proposalId: bid.id, variationId: target, ...args });
      // Same document back with a note: the request was declined, so the words stay to be rephrased.
      const declined = !!args.instruction && !!reply.note && reply.renderId === saved?.renderId;
      if (args.instruction && !declined) setTexts(t => ({ ...t, [target]: '' }));
      setOutcomes(o => ({ ...o, [reply.variationId]: { ...(refreshed ? o[reply.variationId] : undefined), declined, note: reply.note ?? (refreshed ? o[reply.variationId]?.note : undefined), changes: reply.lockedChanges?.length ? reply.lockedChanges : refreshed ? o[reply.variationId]?.changes : undefined } }));
      // The price moved while this was written: one free refresh, never a loop.
      if (needsRefresh(reply, refreshed)) await run({}, true);
    } catch (e) {
      setOutcomes(o => ({ ...o, [target]: { ...o[target], error: explain(e) } }));
    }
  }

  useEffect(() => {
    if (!active || !variationId || !shouldAutoGenerate(input, variationId, tried.current)) return;
    tried.current.add(`${variationId}:${versionId}`);
    setOutcomes(o => ({ ...o, [variationId]: {} }));
    void run({});
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const title = `${bid.proposal_number ?? 'Proposal'} ${bid.project_name ?? ''}`.trim();
  const html = useMemo(
    () => (saved ? printDocument(saved.html, title, { acceptedFor: [bid.client_company, bid.client_name].find(n => n?.trim()) ?? undefined }) : ''),
    [saved?.html, title, bid.client_company, bid.client_name]
  );
  const shown = versions.find(v => v.id === saved?.proposalVersionId)?.number;
  const progress = !saved ? `Writing your document. A first draft takes 10 seconds to a minute. ${seconds} s` : `Making the change. ${seconds} s`;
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
        <Button asChild size="sm"><Link to="/knowledge">Open Knowledge → Proposal Style</Link></Button>
      </Message>
    );
  }
  if (state === 'none') return <Message>No document was saved for this proposal.</Message>;
  if (state === 'generating' && !saved) return <Message><p role="status">{progress}</p></Message>;
  if (state === 'error' && !saved) {
    return (
      <Message>
        <p className="text-red-600" role="alert">{outcome?.error?.text}</p>
        {outcome?.error?.style && <p>{STYLE_LEAD}<Link to="/knowledge" className="underline">Knowledge → Proposal Style</Link>.</p>}
        <Button size="sm" onClick={() => run({})} disabled={running}>Retry</Button>
      </Message>
    );
  }

  return (
    <div className="flex flex-col lg:h-full lg:min-h-0">
      <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {runningHere && <p className="border-b border-[var(--line)] px-4 py-2 text-sm text-[var(--content-muted-text)] md:px-6" role="status">{progress}</p>}
        {outcome && (outcome.note !== undefined || outcome.error !== undefined || !!outcome.changes?.length) && (
          <DocumentNotice outcome={outcome} busy={running} onDismiss={() => setOutcomes(o => ({ ...o, [vid]: {} }))} onFresh={() => run({ redraft: true })} />
        )}
        <p className="px-4 pt-3 text-xs tabular-nums text-[var(--content-muted-text)] md:px-6">
          {lockedLine ?? (shown ? `Shows version ${shown}.` : 'Shows an earlier version.')}
          {isBehind(saved, versionId) && editable && !running && ' A newer price has been applied.'}
          {bid.status === 'Submitted' && ' Changes here reach your customer when you send again.'}
          {unapplied && editable && " Changes since aren't applied yet. Apply a price in the chat to include them."}
        </p>
        <div className="p-4 md:px-6">
          <DocumentFrame
            html={html}
            title={`Proposal ${title}`}
            selected={selected}
            readOnly={!editable || running}
            onSelect={setSelected}
            onBlocks={setBlocks}
            onEnter={() => field.current?.focus()}
          />
        </div>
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
          onSend={() => run({ instruction: texts[vid], selectionBlockId: selected })}
        />
      )}
    </div>
  );
}
