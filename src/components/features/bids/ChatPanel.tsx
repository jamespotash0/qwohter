/** Pricing chat: the dealer types instructions, the AI proposes, nothing is priced until Apply. */

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useApplyProposal, useRejectProposal, useSendChat } from '@/hooks/queries/useBids';
import type { BidMessage, BidVersion } from '@/services/bidsService';

interface Props {
  bidId: string;
  messages: BidMessage[];
  versions: BidVersion[];
  /** Prefills the input (from the dashboard assistant); never sent without the dealer. */
  initialText?: string;
}

export function ChatPanel({ bidId, messages, versions, initialText }: Props) {
  const send = useSendChat(bidId);
  const apply = useApplyProposal(bidId);
  const reject = useRejectProposal(bidId);
  const [text, setText] = useState(initialText ?? '');
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = send.isPending || apply.isPending || reject.isPending;

  // Scroll the message window, not the page, to the newest message.
  useEffect(() => {
    const box = end.current?.parentElement;
    if (box) box.scrollTop = box.scrollHeight;
  }, [messages.length, send.isPending]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
  }

  const submit = () => {
    const t = text.trim();
    if (!t || busy) return;
    run(async () => {
      await send.mutateAsync(t);
      setText('');
    });
  };

  // A new instruction replaces this proposal, so it's rejected rather than left open.
  const change = (id: string) =>
    run(async () => {
      await reject.mutateAsync(id);
      setText('Change: ');
      input.current?.focus();
    });

  const versionNumber = (id: string | null) => versions.find(v => v.id === id)?.number;

  return (
    <div className="flex h-[calc(100dvh-14rem)] min-h-[420px] flex-col rounded-lg border">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-sm">
        {!messages.length && (
          <p className="text-gray-500">Tell me how to price this proposal, e.g. "30% markup on product, 5 installers at $200 a day".</p>
        )}
        {messages.map(m => (
          <div key={m.id} className={m.role === 'user' ? 'ml-8 rounded-lg bg-gray-100 p-2 dark:bg-gray-800' : 'mr-4'}>
            <p className="whitespace-pre-wrap">{m.content}</p>
            {m.state === 'proposed' && (
              <div className="mt-2 flex gap-2">
                <Button size="sm" onClick={() => run(() => apply.mutateAsync(m.id))} disabled={busy}>Apply</Button>
                <Button size="sm" variant="outline" onClick={() => change(m.id)} disabled={busy}>Change</Button>
              </div>
            )}
            {m.state === 'applied' && <p className="mt-1 text-xs text-gray-500">Applied as v{versionNumber(m.version_id) ?? '?'}</p>}
            {m.state === 'rejected' && <p className="mt-1 text-xs text-gray-500">Not applied</p>}
          </div>
        ))}
        {send.isPending && <p className="text-gray-500">Thinking…</p>}
        <div ref={end} />
      </div>
      <div className="space-y-2 border-t p-3">
        <Textarea
          ref={input}
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Price this proposal…"
          aria-label="Pricing instruction"
          rows={2}
        />
        <div className="flex justify-end">
          <Button size="sm" onClick={submit} disabled={busy || !text.trim()}>Send</Button>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}
