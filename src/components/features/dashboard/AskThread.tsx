/** The ask box and the conversation under it. The conversation lives only as long as the page. */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ask, type AskMessage, type AskTurn } from '@/services/askService';
import { useBidUpload } from '@/components/features/bids/useBidUpload';
import { isAppHref } from '@shared/ask/tools.ts';
import { AskBox } from './AskBox';
import { ActionCard } from './ActionCard';

// The model writes light markdown; bold is the only mark that reads badly as raw text.
const withBold = (text: string) =>
  text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));

type Turn = { role: 'user'; content: string } | ({ role: 'assistant'; content: string } & Pick<AskTurn, 'actions' | 'links'>);

export function AskThread({ orgId }: { orgId: string | undefined }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const upload = useBidUpload(orgId);

  async function send(message: string) {
    setError(null);
    const history: AskMessage[] = turns.map(t => ({ role: t.role, content: t.content }));
    setTurns(t => [...t, { role: 'user', content: message }]);
    setThinking(true);
    try {
      const turn = await ask(history, message);
      setTurns(t => [
        ...t,
        { role: 'assistant', content: turn.reply || 'Here is what I found.', actions: turn.actions ?? [],
          // Model-supplied: an external or javascript: href must never become a link.
          links: (turn.links ?? []).filter(l => isAppHref(l.href)) },
      ]);
    } catch (e) {
      // Drop the unanswered question so the next ask's history stays user/assistant pairs.
      setTurns(t => t.slice(0, -1));
      setError(e instanceof Error ? e.message : 'The assistant could not answer just now. Try again.');
    } finally {
      setThinking(false);
    }
  }

  const failed = upload.results.filter(r => !r.ok);

  return (
    <div className="space-y-4">
      <AskBox onAsk={send} onFiles={upload.upload} thinking={thinking} uploading={upload.busy} showSuggestions={turns.length === 0} />

      {upload.busy && <p className="text-sm text-[var(--content-muted-text)]">Reading your files…</p>}
      {upload.error && <p className="text-sm text-red-600">{upload.error}</p>}
      {failed.map((r, i) => (
        <p key={i} className="text-sm text-red-600">{r.name}: {r.error}</p>
      ))}
      {upload.created && (
        <p className="text-sm">
          Proposal {upload.created.bid_number} was started.{' '}
          <Link to={`/bids/${upload.created.id}`} className="font-medium text-[var(--brand-coral-ink)] hover:underline">
            Open it
          </Link>
        </p>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}

      {turns.length > 0 && (
        <div className="space-y-4 pt-2">
          {turns.map((t, i) =>
            t.role === 'user' ? (
              <div key={i} className="flex justify-end">
                <p className="max-w-[80%] whitespace-pre-wrap rounded-2xl bg-[var(--accent-cream)] px-4 py-2 text-[var(--content-header-text)]">
                  {t.content}
                </p>
              </div>
            ) : (
              <div key={i} className="space-y-3">
                <p className="whitespace-pre-wrap leading-relaxed text-[var(--content-header-text)]">{withBold(t.content)}</p>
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
                {t.actions.map((a, n) => (
                  <ActionCard key={`${a.id}-${n}`} action={a} orgId={orgId} />
                ))}
              </div>
            )
          )}
          {thinking && <p className="text-sm text-[var(--content-muted-text)]">Thinking…</p>}
        </div>
      )}
    </div>
  );
}
