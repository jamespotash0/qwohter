/** The proposal chat: price and wording in one thread. It asks for the quote first, and prices change only on Apply. */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LockSimple, WarningCircle } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { bidKeys, useApplyProposal, useRejectProposal, useSendChat } from '@/hooks/queries/useBids';
import { writeDocument } from '@/hooks/queries/useProposalDocument';
import type { Bid, BidDocument, BidLine, BidMessage, BidVersion, WordingEntry } from '@/services/bidsService';
import { AskBox } from '@/components/features/dashboard/AskBox';
import { AskMarkdown } from '@/components/features/dashboard/AskMarkdown';
import { AskThinking } from '@/components/features/dashboard/AskThinking';
import { QwohterMark } from '@/components/features/dashboard/QwohterMark';
import type { Priced } from '@shared/bid/types.ts';
import type { Block } from './documentState';
import { FilesPanel } from './FilesPanel';
import { LinesDialog } from './LinesDialog';
import { MessageHeader } from './MessageHeader';
import { PriceCard } from './PriceCard';
import { RememberCard } from './RememberCard';
import { ReviewCard } from './ReviewCard';
import { routeMessage } from './routeMessage';
import { buildThread } from './thread';
import { useBidUpload } from './useBidUpload';

interface Props {
  bid: Pick<Bid, 'id' | 'organization_id'>;
  messages: BidMessage[];
  wording: WordingEntry[];
  versions: BidVersion[];
  versionNumber?: number;
  documents: BidDocument[];
  lines: BidLine[];
  fileNames: Record<string, string>;
  filePaths: Record<string, string>;
  /** "1001.2"; null when the proposal has one variation. */
  quoteLabel: (variationId: string | null) => string | null;
  /** "1001.2 Modernfold". */
  nameOf: (variationId: string | null) => string | null;
  /** On screen: messages and files go to this one. Unset while a new one waits for its quote. */
  variationId?: string;
  /** It has a price, so there is a document to reword. */
  hasDocument: boolean;
  livePrice: Priced;
  /** The part of the document the next message is about. */
  part: Block | null;
  blocks: Block[];
  onPart: (b: Block | null) => void;
  /** Prefills the input (from the dashboard assistant); never sent without the dealer. */
  initialText?: string;
  /** Set by a send attempt: what still stops it, beyond the line and file checks. */
  sendIssues: string[] | null;
  /** Line changes that aren't in a version yet. */
  unapplied: string[];
  /** Won or rejected: history only. */
  locked: 'won' | 'lost' | null;
  /** Opens a won proposal for revision. Left out when it was never priced here. */
  onChangeOrder?: () => void;
  /** Owned by the page, so the preview can open the file picker and focus the message box. */
  picker: RefObject<HTMLInputElement | null>;
  field: RefObject<HTMLTextAreaElement | null>;
}

const STARTERS = ['30% markup on product', 'Add 5 installers for 3 days at $200 a day', 'Add freight at $850'];

export function ChatPanel({
  bid, messages, wording, versions, versionNumber, documents, lines, fileNames, filePaths, quoteLabel, nameOf, variationId, hasDocument, livePrice,
  part, blocks, onPart, initialText, sendIssues, unapplied, locked, onChangeOrder, picker, field,
}: Props) {
  const qc = useQueryClient();
  const send = useSendChat(bid.id);
  const apply = useApplyProposal(bid.id);
  const reject = useRejectProposal(bid.id);
  const upload = useBidUpload(bid.organization_id, bid);
  const [error, setError] = useState<string | null>(null);
  // `n` remounts the box, so the same words can be put back twice.
  const [draft, setDraft] = useState({ text: initialText ?? '', n: 0 });
  // What was just asked, until it shows up in the thread.
  const [asked, setAsked] = useState<{ text: string; variationId?: string; wording: boolean } | null>(null);
  const [seeLines, setSeeLines] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const busy = !!asked || apply.isPending || reject.isPending;
  const hasFiles = documents.some(d => d.variation_id === variationId);
  const hasLines = lines.some(l => l.variation_id === variationId && !l.removed_at);

  // When the input box grows, the window shrinks from below: keep the same lines above it.
  const fromBottom = useRef(0);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => { el.scrollTop = el.scrollHeight - el.clientHeight - fromBottom.current; });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, wording.length, asked, upload.busy, upload.results.length, sendIssues]);

  const put = (text: string) => setDraft(d => ({ text, n: d.n + 1 }));
  // Never over something typed while waiting.
  const giveBack = (text: string) => { if (!field.current?.value.trim()) put(text); };

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
      return false;
    }
  }

  async function reword(text: string, on: string | undefined, block: string | null, ready = hasDocument) {
    if (!on || !ready) {
      setError('Set a price first, then I can change how the proposal reads.');
      return giveBack(text);
    }
    setAsked({ text, variationId: on, wording: true });
    const result = await writeDocument(qc, { proposalId: bid.id, variationId: on, instruction: text, selectionBlockId: block });
    // The request is in the thread either way; the preview says why it failed.
    await qc.invalidateQueries({ queryKey: bidKeys.detail(bid.id), exact: true });
    if (result !== 'ok') giveBack(text);
  }

  /** Everything is fixed when it's asked: switching variation meanwhile doesn't move the answer. */
  async function ask(text: string) {
    if (busy) return;
    const [on, block] = [variationId, part];
    setAsked({ text, variationId: on, wording: routeMessage(block) === 'document' });
    const ok = await run(async () => {
      if (routeMessage(block) === 'document') await reword(text, on, block!.id);
      else if ('wording' in await send.mutateAsync({ text, variationId: on })) await reword(text, on, block?.id ?? null);
    });
    setAsked(null);
    if (ok) onPart(null);
    else giveBack(text);
  }

  async function applyIt(m: BidMessage) {
    if (!await run(() => apply.mutateAsync(m.id)) || !m.then_wording || !m.variation_id) return;
    await run(() => reword(m.then_wording!, m.variation_id!, null, true));
    setAsked(null);
  }

  // A new instruction replaces this suggestion, so it's rejected rather than left open.
  const change = (id: string) => run(async () => {
    await reject.mutateAsync(id);
    put('Change: ');
  });
  const version = (id: string | null) => versions.find(v => v.id === id);
  const thread = buildThread(messages, wording);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <FilesPanel documents={documents} fileNames={fileNames} filePaths={filePaths} quoteLabel={quoteLabel} startOpen={!versions.length} onAdd={locked ? undefined : () => picker.current?.click()} />
      <div ref={scroller} onScroll={e => { const el = e.currentTarget; fromBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight; }} className="min-h-0 flex-1 overflow-y-auto px-4 md:px-6">
        <div className="mx-auto flex w-full max-w-2xl flex-col space-y-6 py-6">
          <Assistant>
            <AskMarkdown
              text={hasFiles
                ? hasDocument
                  ? "Your proposal is ready. Ask me to change the price, or how it reads, in your own words: \"shorten the intro\", \"add freight at $850\"."
                  : "I've read your files and pulled in the lines. How would you like to price it? Give me your markup, labor and freight, or anything to add or leave out."
                : "Let's put this quote together. **Drop in the manufacturer's quote** (PDF, Excel or .sif) and I'll read the lines for you. Then tell me how you'd like to price it, in your own words."}
            />
            {hasLines && <Button variant="outline" size="sm" className="h-8" onClick={() => setSeeLines(true)}>See lines</Button>}
            {hasFiles && !messages.length && !locked && (
              <div className="flex flex-wrap gap-2">
                {STARTERS.map(s => (
                  <button key={s} type="button" disabled={busy} onClick={() => ask(s)}
                    className="rounded-full border border-[var(--line)] px-3 py-1 text-sm text-[var(--content-header-text)] hover:bg-[var(--accent-cream)] disabled:opacity-50">
                    {s}
                  </button>
                ))}
              </div>
            )}
          </Assistant>

          {thread.map(item => {
            if (item.kind === 'wording') {
              return (
                <div key={item.id} className="space-y-6">
                  <Mine about={quoteLabel(item.variationId)}>{item.prompt}</Mine>
                  <Assistant>
                    <AskMarkdown text={item.result} />
                    {item.entry.rule && !locked && <RememberCard bidId={bid.id} entry={item.entry} />}
                  </Assistant>
                </div>
              );
            }
            const m = item.message;
            if (m.role === 'user') return <Mine key={m.id} about={quoteLabel(m.variation_id)}>{m.content}</Mine>;
            return (
              <Assistant key={m.id}>
                <AskMarkdown text={m.content} />
                {/* Suggestions from before variations were recorded have their figures in the text. */}
                {m.variation_id && m.proposed_totals && (
                  <PriceCard
                    priced={m.proposed_totals as unknown as Priced} before={version(m.base_version_id)?.totals as unknown as Priced | undefined}
                    variationId={m.variation_id} nameOf={nameOf} onSeeLines={() => setSeeLines(true)}
                  />
                )}
                {m.then_wording && m.state === 'proposed' && <p className="text-sm text-[var(--content-muted-text)]">When you apply this, I'll also change the wording: “{m.then_wording}”</p>}
                {m.state === 'proposed' && !locked && (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => applyIt(m)} disabled={busy}>Apply to quote</Button>
                    <Button size="sm" variant="outline" onClick={() => change(m.id)} disabled={busy}>Change</Button>
                  </div>
                )}
                {m.state === 'applied' && <p className="text-xs text-[var(--content-muted-text)]">Applied as version {version(m.version_id)?.number ?? '?'}</p>}
                {m.state === 'rejected' && <p className="text-xs text-[var(--content-muted-text)]">Not applied</p>}
              </Assistant>
            );
          })}

          {!locked && <ReviewCard bidId={bid.id} documents={documents} lines={lines} fileNames={fileNames} quoteLabel={quoteLabel} sendIssues={sendIssues} onSeeLines={() => setSeeLines(true)} />}

          {/* Read files arrive in the thread as documents; only the in-flight state and failures live here. */}
          {(upload.busy || !!upload.error || upload.results.some(r => !r.ok)) && (
            <Assistant>
              {upload.busy && <p className="text-sm text-[var(--content-muted-text)]">Reading your files…</p>}
              {upload.error && <p className="text-sm text-red-600">{upload.error}</p>}
              {upload.results.filter(r => !r.ok).map((r, i) => (
                <p key={i} className="text-sm text-red-600">{r.name}: {r.error}</p>
              ))}
            </Assistant>
          )}

          {asked && (
            <>
              <Mine about={quoteLabel(asked.variationId ?? null)}>{asked.text}</Mine>
              <AskThinking key={String(asked.wording)} question={asked.text} line={asked.wording ? 'Updating your proposal…' : undefined} />
            </>
          )}
        </div>
      </div>

      <div className="mx-auto w-full max-w-2xl space-y-2 px-4 pb-4 md:px-6">
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {unapplied.length > 0 && !locked && (
          <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <WarningCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>Not applied since version {versionNumber}: {unapplied.join('; ')}. Apply a price to save it to the proposal.</span>
          </p>
        )}
        {locked ? (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--line)] bg-[var(--accent-cream)] px-4 py-3 text-sm text-[var(--content-header-text)]">
            <LockSimple className="h-4 w-4 shrink-0" aria-hidden />
            <span className="flex-1">{locked === 'won' ? 'Won, so this proposal is locked.' : 'Rejected, so this proposal is locked.'}</span>
            {locked === 'won' && onChangeOrder && <Button size="sm" variant="outline" className="h-10" onClick={onChangeOrder}>Start change order</Button>}
          </div>
        ) : (
        <AskBox
          key={draft.n}
          initialText={draft.text}
          header={<MessageHeader name={nameOf(variationId ?? null)} part={part} blocks={hasDocument ? blocks : []} onPart={onPart} />}
          onAsk={ask}
          onFiles={files => upload.upload(files, variationId)}
          thinking={busy}
          uploading={upload.busy}
          picker={picker}
          field={field}
          placeholder={part ? 'What should change here?' : hasDocument ? 'Change the price or the wording, or drop a file' : hasFiles ? 'How would you like to price it?' : 'Drop in the quote, or tell me about the job'}
        />
        )}
      </div>
      <LinesDialog open={seeLines} onClose={() => setSeeLines(false)} name={nameOf(variationId ?? null)} bidId={bid.id} variationId={variationId} lines={lines} livePrice={livePrice} locked={!!locked} />
    </div>
  );
}

/** The dealer's words, with the variation they were about when there are several. */
function Mine({ about, children }: { about: string | null; children: string }) {
  return (
    <div className="flex flex-col items-end gap-1">
      {about && <span className="text-xs tabular-nums text-[var(--content-muted-text)]">{about}</span>}
      <p className="max-w-[80%] whitespace-pre-wrap break-words rounded-xl bg-[var(--accent-cream)] px-4 py-2 text-sm leading-6 text-[var(--content-header-text)]">{children}</p>
    </div>
  );
}

function Assistant({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <QwohterMark className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1 space-y-3">{children}</div>
    </div>
  );
}
