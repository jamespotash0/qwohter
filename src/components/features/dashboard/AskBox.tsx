/** The dashboard's one box: type a question, or drop a manufacturer quote to start a proposal. */

import { useRef, useState } from 'react';
import {
  ArrowUp,
  CalendarBlank,
  ClockCountdown,
  FileText,
  HourglassMedium,
  Paperclip,
  PencilSimpleLine,
  PaperPlaneTilt,
  Truck,
  WarningCircle,
} from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// One per ask read tool and filter (list_bids, list_jobs, list_orders, get_schedule); nothing it can't look up.
const SUGGESTIONS = [
  { icon: FileText, text: 'Which proposals are due this week?' },
  { icon: PencilSimpleLine, text: 'Which proposals are still in draft?' },
  { icon: PaperPlaneTilt, text: 'Which proposals are out with the customer?' },
  { icon: WarningCircle, text: 'Which jobs are running late?' },
  { icon: Truck, text: 'Which orders are past their delivery date?' },
  { icon: HourglassMedium, text: 'Which orders are waiting on an acknowledgement?' },
  { icon: CalendarBlank, text: "What's on the schedule this week?" },
  { icon: ClockCountdown, text: "Who's on site tomorrow?" },
];

interface Props {
  onAsk: (text: string) => void;
  onFiles: (files: File[]) => void;
  thinking: boolean;
  uploading: boolean;
  /** Off once a conversation has started. */
  showSuggestions: boolean;
}

export function AskBox({ onAsk, onFiles, thinking, uploading, showSuggestions }: Props) {
  const [text, setText] = useState('');
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const busy = thinking || uploading;

  const send = (t = text) => {
    if (!t.trim() || busy) return;
    onAsk(t.trim());
    setText('');
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={e => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={e => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer.files.length) onFiles(Array.from(e.dataTransfer.files));
        }}
        className={cn(
          'flex items-end gap-2 rounded-2xl border-2 bg-white p-2 transition-colors dark:bg-gray-900',
          over ? 'border-[var(--brand-coral)] bg-[var(--accent-cream)]' : 'border-[var(--accent-cream)] focus-within:border-[var(--line)]'
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Attach a manufacturer quote"
          title="Attach a manufacturer quote"
          disabled={busy}
          onClick={() => picker.current?.click()}
          className="h-10 w-10 shrink-0 text-[var(--content-muted-text)]"
        >
          <Paperclip className="h-5 w-5" />
        </Button>
        <textarea
          value={text}
          rows={1}
          autoFocus
          aria-label="Ask anything, or drop a manufacturer quote"
          placeholder={uploading ? 'Reading your files…' : 'Ask anything, or drop a manufacturer quote…'}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          onPaste={e => {
            if (!e.clipboardData.files.length) return;
            e.preventDefault();
            onFiles(Array.from(e.clipboardData.files));
          }}
          className="[field-sizing:content] max-h-60 min-h-[40px] flex-1 resize-none bg-transparent px-1 py-2 text-base text-[var(--content-header-text)] outline-none placeholder:text-[var(--content-muted-text)]"
        />
        <Button
          type="button"
          size="icon"
          aria-label="Ask"
          disabled={busy || !text.trim()}
          onClick={() => send()}
          className="h-10 w-10 shrink-0 rounded-xl"
        >
          <ArrowUp className="h-5 w-5" weight="bold" />
        </Button>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={e => {
            if (e.target.files?.length) onFiles(Array.from(e.target.files));
            e.target.value = '';
          }}
        />
      </div>

      {showSuggestions && (
        <ul className="grid gap-1 sm:grid-cols-2">
          {SUGGESTIONS.map(({ icon: Icon, text: q }) => (
            <li key={q}>
              <button
                type="button"
                disabled={busy}
                onClick={() => send(q)}
                className="group flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-[var(--content-header-text)] transition-colors hover:bg-[var(--accent-cream)] disabled:opacity-50"
              >
                <Icon className="h-4 w-4 shrink-0 text-[var(--content-muted-text)] group-hover:text-[var(--brand-coral-ink)]" />
                {q}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
