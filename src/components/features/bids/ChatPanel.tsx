/** The proposal chat: files go in here and show in the thread; it asks for the quote first and prices by Apply. */

import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { CheckCircle, Clock, FilePlus, FileText, LockSimple, WarningCircle } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { useApplyProposal, useRejectProposal, useSendChat } from '@/hooks/queries/useBids';
import { checkOf, docName, type Bid, type BidDocument, type BidLine, type BidMessage, type BidVersion } from '@/services/bidsService';
import { AskBox } from '@/components/features/dashboard/AskBox';
import { AskMarkdown } from '@/components/features/dashboard/AskMarkdown';
import { AskThinking } from '@/components/features/dashboard/AskThinking';
import { QwohterMark } from '@/components/features/dashboard/QwohterMark';
import { useBidUpload } from './useBidUpload';
import { ReviewCard } from './ReviewCard';

interface Props {
  bid: Pick<Bid, 'id' | 'organization_id'>;
  messages: BidMessage[];
  versions: BidVersion[];
  documents: BidDocument[];
  lines: BidLine[];
  fileNames: Record<string, string>;
  /** "QA-9001.2" for a variation id; shown on a file when the proposal has more than one quote. */
  quoteLabel: (variationId: string | null) => string | null;
  hasFiles: boolean;
  /** Files go to this variation; omitted opens a new one. */
  variationId?: string;
  /** Prefills the input (from the dashboard assistant); never sent without the dealer. */
  initialText?: string;
  /** Set by a send attempt: what still stops it, beyond the line and file checks. */
  sendIssues: string[] | null;
  /** Won or rejected: history only. */
  locked: 'won' | 'lost' | null;
  /** Owned by the page, so the preview can open the file picker and focus the message box. */
  picker: RefObject<HTMLInputElement | null>;
  field: RefObject<HTMLTextAreaElement | null>;
}

const STARTERS = ['30% markup on product', 'Add 5 installers for 3 days at $200 a day', 'Add freight at $850'];

export function ChatPanel({ bid, messages, versions, documents, lines, fileNames, quoteLabel, hasFiles, variationId, initialText, sendIssues, locked, picker, field }: Props) {
  const send = useSendChat(bid.id);
  const apply = useApplyProposal(bid.id);
  const reject = useRejectProposal(bid.id);
  const upload = useBidUpload(bid.organization_id, bid);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState(initialText ?? '');
  const scroller = useRef<HTMLDivElement>(null);
  const busy = send.isPending || apply.isPending || reject.isPending;

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, documents.length, send.isPending, upload.busy, upload.results.length, sendIssues]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
  }

  const ask = (t: string) => { if (!busy) run(() => send.mutateAsync({ text: t, variationId })); };
  // A new instruction replaces this proposal, so it's rejected rather than left open.
  const change = (id: string) => run(async () => {
    await reject.mutateAsync(id);
    setDraft('Change: ');
  });
  const versionNumber = (id: string | null) => versions.find(v => v.id === id)?.number;
  // Files and messages in one thread, in the order they arrived.
  const thread = [
    ...messages.map(m => ({ at: m.created_at, m, d: undefined })),
    ...documents.map(d => ({ at: d.created_at, m: undefined, d })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 md:px-6">
        <div className="mx-auto flex w-full max-w-2xl flex-col space-y-6 py-6">
          <Assistant>
            <AskMarkdown
              text={hasFiles
                ? "I've read your files. Tell me how to price it: markup, labor, freight, anything to add or leave out."
                : "Let's build this quote. **Drop the manufacturer quote** (PDF, Excel or .sif) and I'll pull the lines in, then tell me how you'd like it priced. Or tell me about the job first."}
            />
            {!hasFiles && (
              <button
                type="button"
                disabled={upload.busy}
                onClick={() => picker.current?.click()}
                className="flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-[var(--line)] px-4 py-8 text-sm text-[var(--content-muted-text)] transition-colors hover:border-[var(--brand-coral)] hover:bg-[var(--accent-cream)] disabled:opacity-50"
              >
                <FilePlus className="h-6 w-6 text-[var(--brand-coral-ink)]" />
                <span className="font-medium text-[var(--content-header-text)]">Upload quote files</span>
                <span>Manufacturer quotes, plans, specs or the request email</span>
              </button>
            )}
            {hasFiles && !messages.length && (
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

          {thread.map(({ m, d }) =>
            d ? (
              <FileChip key={d.id} doc={d} name={docName(d, fileNames)} quote={quoteLabel(d.variation_id)} />
            ) : !m ? null : m.role === 'user' ? (
              <div key={m.id} className="flex justify-end">
                <p className="max-w-[80%] whitespace-pre-wrap rounded-3xl bg-[var(--accent-cream)] px-5 py-2.5 text-base leading-7 text-[var(--content-header-text)]">{m.content}</p>
              </div>
            ) : (
              <Assistant key={m.id}>
                <AskMarkdown text={m.content} />
                {m.state === 'proposed' && !locked && (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => run(() => apply.mutateAsync(m.id))} disabled={busy}>Apply to quote</Button>
                    <Button size="sm" variant="outline" onClick={() => change(m.id)} disabled={busy}>Change</Button>
                  </div>
                )}
                {m.state === 'applied' && <p className="text-xs text-[var(--content-muted-text)]">Added to the quote as v{versionNumber(m.version_id) ?? '?'}</p>}
                {m.state === 'rejected' && <p className="text-xs text-[var(--content-muted-text)]">Not applied</p>}
              </Assistant>
            )
          )}

          {!locked && <ReviewCard bidId={bid.id} documents={documents} lines={lines} fileNames={fileNames} quoteLabel={quoteLabel} sendIssues={sendIssues} />}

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

          {send.isPending && <AskThinking question={messages.at(-1)?.content ?? ''} />}
        </div>
      </div>

      <div className="mx-auto w-full max-w-2xl space-y-2 px-4 pb-4 md:px-6">
        {error && <p className="text-sm text-red-600">{error}</p>}
        {locked ? (
          <p className="flex items-center gap-2 rounded-2xl border border-[var(--line)] bg-[var(--accent-cream)] px-4 py-3 text-sm text-[var(--content-header-text)]">
            <LockSimple className="h-4 w-4 shrink-0" aria-hidden />
            {locked === 'won' ? 'Won, so this proposal is locked. Start a change order to revise it.' : 'Rejected, so this proposal is locked.'}
          </p>
        ) : (
        <AskBox
          key={draft}
          initialText={draft}
          onAsk={ask}
          onFiles={files => upload.upload(files, variationId)}
          thinking={busy}
          uploading={upload.busy}
          picker={picker}
          field={field}
          placeholder={hasFiles ? 'Tell me how to price it' : 'Drop the quote, or tell me about the job'}
        />
        )}
      </div>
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

function FileChip({ doc, name, quote }: { doc: BidDocument; name: string; quote: string | null }) {
  const c = checkOf(doc);
  const status = doc.error
    ? { icon: WarningCircle, tone: 'text-red-600', text: doc.error }
    : !c
      ? { icon: Clock, tone: 'text-[var(--content-muted-text)]', text: doc.status === 'pending' ? 'Reading…' : 'Read, not checked' }
      : c.ok || c.accepted_by
        ? { icon: CheckCircle, tone: 'text-green-700', text: c.ok ? 'Read and checked against its totals' : 'Read, difference accepted' }
        : { icon: WarningCircle, tone: 'text-amber-700', text: `${c.flags.length} to resolve on the quote` };
  const Icon = status.icon;
  return (
    <div className="flex justify-end">
      <div className="flex w-full max-w-sm items-start gap-3 rounded-2xl border border-[var(--line)] bg-[var(--content-bg)] px-4 py-3">
        <FileText className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand-coral-ink)]" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate whitespace-nowrap text-sm font-medium text-[var(--content-header-text)]" title={name}>{name}</p>
          <p className={`flex items-center gap-1 text-xs ${status.tone}`}>
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate">{status.text}</span>
            {quote && <span className="ml-auto shrink-0 tabular-nums text-[var(--content-muted-text)]">{quote}</span>}
          </p>
        </div>
      </div>
    </div>
  );
}
