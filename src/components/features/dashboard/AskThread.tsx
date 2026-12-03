/** The dashboard chat. The conversation lives only as long as the page. */

import { useLayoutEffect, useRef, useState } from 'react';
import { CalendarBlank, ClockCountdown, FilePlus, FileText, PaperPlaneTilt, PencilSimpleLine, WarningCircle } from '@phosphor-icons/react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ask, type AskMessage, type AskTurn } from '@/services/askService';
import { useBidUpload } from '@/components/features/bids/useBidUpload';
import { isAppHref } from '@shared/ask/tools.ts';
import { AskBox } from './AskBox';
import { AskMarkdown } from './AskMarkdown';
import { ActionCard } from './ActionCard';
import { AskThinking } from './AskThinking';
import { QwohterMark } from './QwohterMark';

// James's list: one per thing the assistant can look up.
const ASK_CHIPS = [
  { label: 'Which proposals are due this week?', Icon: FileText },
  { label: 'Which proposals are still in draft?', Icon: PencilSimpleLine },
  { label: 'Which proposals are out with the customer?', Icon: PaperPlaneTilt },
  { label: 'Which projects are running late?', Icon: WarningCircle },
  { label: "What's on the schedule this week?", Icon: CalendarBlank },
  { label: "Who's on site tomorrow?", Icon: ClockCountdown },
];
const chipClass =
  'inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] px-3.5 py-1.5 text-sm text-[var(--content-header-text)] transition-colors hover:bg-[var(--accent-cream)] disabled:opacity-50';

type Turn = { id: number } & (
  | { role: 'user'; content: string; error?: string }
  | ({ role: 'assistant'; content: string } & Pick<AskTurn, 'actions' | 'links'>)
);

export function AskThread({ orgId, greeting, subline }: { orgId: string | undefined; greeting: string; subline: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [thinking, setThinking] = useState(false);
  const upload = useBidUpload(orgId);
  const nextId = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pinned = useRef(true);
  const empty = turns.length === 0;
  const lastQuestion = [...turns].reverse().find(t => t.role === 'user')?.content ?? '';

  // Follow new messages only while the reader is at the bottom; scrolling up to read stops it.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [turns, thinking]);
  const onScroll = () => {
    const el = scroller.current;
    if (el) pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  async function send(message: string) {
    // Failed questions got no answer, so leaving them out keeps the history user/assistant pairs.
    const history: AskMessage[] = turns
      .filter(t => t.role === 'assistant' || !t.error)
      .map(t => ({ role: t.role, content: t.content }));
    const id = nextId.current++;
    pinned.current = true;
    setTurns(t => [...t, { id, role: 'user', content: message }]);
    setThinking(true);
    try {
      const turn = await ask(history, message);
      setTurns(t => [
        ...t,
        { id: nextId.current++, role: 'assistant', content: turn.reply || 'Here is what I found.', actions: turn.actions ?? [],
          // Model-supplied: an external or javascript: href must never become a link.
          links: (turn.links ?? []).filter(l => isAppHref(l.href)) },
      ]);
    } catch (e) {
      const error = e instanceof Error ? e.message : "I couldn't answer that just now.";
      setTurns(t => t.map(x => (x.id === id ? { ...x, error } : x)));
    } finally {
      setThinking(false);
    }
  }

  function retry(turn: Turn) {
    setTurns(t => t.filter(x => x.id !== turn.id));
    send(turn.content);
  }

  const failed = upload.results.filter(r => !r.ok);
  const uploadNotes = (upload.busy || !!upload.error || failed.length > 0 || !!upload.created) && (
    <div className="space-y-1 px-2 text-sm">
      {upload.busy && <p className="text-[var(--content-muted-text)]">Reading your files…</p>}
      {upload.error && <p className="text-red-600">{upload.error}</p>}
      {failed.map((r, i) => <p key={i} className="text-red-600">{r.name}: {r.error}</p>)}
      {upload.created && (
        <p className="text-[var(--content-header-text)]">
          Proposal {upload.created.bid_number} was started.{' '}
          <Link to={`/bids/${upload.created.id}`} className="font-medium text-[var(--brand-coral-ink)] hover:underline">Open it</Link>
        </p>
      )}
    </div>
  );
  const box = <AskBox onAsk={send} onFiles={upload.upload} thinking={thinking} uploading={upload.busy} picker={picker} />;

  if (empty) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6">
        <div className="ask-enter flex flex-col items-center gap-3 text-center">
          <QwohterMark size={44} />
          <h1 className="text-2xl font-medium tracking-tight text-[var(--content-header-text)] sm:text-[32px]">{greeting}</h1>
          <p className="text-[15px] text-[var(--content-muted-text)]">{subline}</p>
        </div>
        {box}
        {uploadNotes}
        <div className="flex flex-wrap justify-center gap-2">
          {ASK_CHIPS.map(({ label, Icon }) => (
            <button key={label} type="button" disabled={thinking || upload.busy} onClick={() => send(label)} className={chipClass}>
              <Icon className="h-4 w-4 text-[var(--brand-coral-ink)]" aria-hidden />
              {label}
            </button>
          ))}
          <button type="button" disabled={upload.busy} onClick={() => picker.current?.click()} className={chipClass}>
            <FilePlus className="h-4 w-4 text-[var(--brand-coral-ink)]" aria-hidden />
            Start a proposal from a quote
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mx-auto flex w-full max-w-3xl justify-end">
        <Button variant="ghost" size="sm" disabled={thinking} onClick={() => setTurns([])}>New chat</Button>
      </div>

      {/* Only this scrolls; short conversations sit just above the composer, as in claude.ai. */}
      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-end space-y-6 pb-8 pt-2">
          {turns.map(t =>
            t.role === 'user' ? (
              <div key={t.id} className="ask-enter flex flex-col items-end gap-1">
                <p className="max-w-[80%] whitespace-pre-wrap rounded-2xl bg-[var(--accent-cream)] px-4 py-2.5 text-[15px] leading-[1.6] text-[var(--content-header-text)]">
                  {t.content}
                </p>
                {t.error && (
                  <p className="text-sm text-red-600">
                    {t.error}{' '}
                    <button type="button" disabled={thinking} onClick={() => retry(t)} className="font-medium underline underline-offset-2 disabled:opacity-50">
                      Retry
                    </button>
                  </p>
                )}
              </div>
            ) : (
              <div key={t.id} className="ask-enter flex gap-3">
                <QwohterMark className="mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1 space-y-3">
                  <AskMarkdown text={t.content} />
                  {t.links.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {t.links.map(l => (
                        <Link
                          key={l.href}
                          to={l.href}
                          className="rounded-full border border-[var(--line)] px-3 py-1 text-sm text-[var(--brand-coral-ink)] hover:bg-[var(--accent-cream)]"
                        >
                          {l.label}
                        </Link>
                      ))}
                    </div>
                  )}
                  {t.actions.map((a, n) => <ActionCard key={`${a.id}-${n}`} action={a} orgId={orgId} />)}
                </div>
              </div>
            )
          )}
          {thinking && <AskThinking question={lastQuestion} />}
        </div>
      </div>

      <div className="mx-auto w-full max-w-3xl space-y-2 bg-[var(--content-bg)]">
        {uploadNotes}
        {box}
      </div>
    </div>
  );
}
