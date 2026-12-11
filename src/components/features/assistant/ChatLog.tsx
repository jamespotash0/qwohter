/** An assistant conversation read top-down in its own scrolling window; shared by the dashboard and settings chats. */

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { CircleNotch, FilePdf, X } from '@phosphor-icons/react';
import { AskMarkdown } from '@/components/features/dashboard/AskMarkdown';
import { AskThinking } from '@/components/features/dashboard/AskThinking';
import { QwohterMark } from '@/components/features/dashboard/QwohterMark';

export type ChatTurn<A> = { id: number } & (
  // files show as chips; shown, when set, is the bubble's text in place of what went to the model.
  | { role: 'user'; content: string; error?: string; files?: string[]; shown?: string }
  | ({ role: 'assistant'; content: string } & A)
);

interface Props<A> {
  turns: ChatTurn<A>[];
  thinking: boolean;
  /** Overrides the guessed status line while thinking. */
  thinkingLine?: string;
  /** thinkingLine is live progress, not a guess; detail is the text being written. */
  thinkingLive?: boolean;
  thinkingDetail?: string;
  /** Finished steps of this turn, shown in order above the live line. */
  thinkingSteps?: string[];
  /** Column width; defaults to max-w-3xl. */
  width?: string;
  onRetry: (turn: ChatTurn<A>) => void;
  /** Links, cards and the like under an assistant reply. */
  renderExtras?: (turn: Extract<ChatTurn<A>, { role: 'assistant' }>) => ReactNode;
}

export function ChatLog<A>({ turns, thinking, thinkingLine, thinkingLive, thinkingDetail, thinkingSteps, width = 'max-w-3xl', onRetry, renderExtras }: Props<A>) {
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const fromBottom = useRef(0);
  const lastQuestion = [...turns].reverse().find(t => t.role === 'user')?.content ?? '';

  const lastId = turns.at(-1)?.id;
  // Follow new messages only while the reader is at the bottom; scrolling up to read stops it.
  // A new question always follows, since the reader just sent it.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (turns.at(-1)?.role === 'user') pinned.current = true;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [turns, thinking, thinkingDetail, thinkingLine, thinkingSteps]);
  // A reply taller than the window opens at its first line, not its last.
  useLayoutEffect(() => {
    const el = scroller.current;
    const reply = el?.querySelector<HTMLElement>('[data-turn]:last-child');
    if (!el || !reply || turns.at(-1)?.role !== 'assistant' || !pinned.current) return;
    if (reply.offsetHeight > el.clientHeight - 32) el.scrollTop = reply.offsetTop - el.offsetTop - 16;
  }, [lastId]);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    fromBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight;
    pinned.current = fromBottom.current < 80;
  };
  // When the input box grows, the window shrinks from below: keep the same lines above it, like a messaging app.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => { el.scrollTop = el.scrollHeight - el.clientHeight - (pinned.current ? 0 : fromBottom.current); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
      <div className={`mx-auto flex w-full ${width} flex-col space-y-6 pb-8 pt-2`}>
        {turns.map(t =>
          // shown '' with no files or error: a message sent by a click, with nothing to show.
          t.role === 'user' && !t.files?.length && t.shown === '' && !t.error ? null : t.role === 'user' ? (
            <div key={t.id} className="ask-enter flex flex-col items-end gap-1">
              {!!t.files?.length && (
                <div className="flex max-w-[80%] flex-wrap justify-end gap-2">{t.files.map(f => <FileChip key={f} name={f} />)}</div>
              )}
              {(t.shown ?? t.content) && (
                <p className="max-w-[80%] whitespace-pre-wrap rounded-xl bg-[var(--accent-cream)] px-4 py-2 text-sm leading-6 text-[var(--content-header-text)]">
                  {t.shown ?? t.content}
                </p>
              )}
              {t.error && (
                <p className="text-sm text-red-600">
                  {t.error}{' '}
                  <button type="button" disabled={thinking} onClick={() => onRetry(t)} className="font-medium underline underline-offset-2 disabled:opacity-50">
                    Retry
                  </button>
                </p>
              )}
            </div>
          ) : (
            <div key={t.id} data-turn className="ask-enter flex gap-3">
              <QwohterMark className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1 space-y-3">
                <AskMarkdown text={t.content} />
                {renderExtras?.(t as Extract<ChatTurn<A>, { role: 'assistant' }>)}
              </div>
            </div>
          )
        )}
        {thinking && <AskThinking question={lastQuestion} line={thinkingLine} live={thinkingLive} detail={thinkingDetail} steps={thinkingSteps} />}
      </div>
    </div>
  );
}

/** An attached file, as a chip: in a sent message or a list of what's on file. */
export function FileChip({ name, onRemove, loading }: { name: string; onRemove?: () => void; loading?: boolean }) {
  return (
    <span title={loading ? `Uploading ${name}` : name} aria-busy={loading} className="inline-flex max-w-64 items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--content-card-bg)] px-3 py-2 text-sm text-[var(--content-header-text)]">
      {loading
        ? <CircleNotch className="h-5 w-5 shrink-0 animate-spin text-[var(--content-muted-text)]" />
        : <FilePdf className="h-5 w-5 shrink-0 text-red-600" weight="fill" />}
      <span className="truncate">{name}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Remove ${name}`} title="Remove"
          className="-mr-1 shrink-0 rounded p-0.5 text-[var(--content-muted-text)] hover:bg-gray-100 hover:text-[var(--content-header-text)]">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </span>
  );
}
