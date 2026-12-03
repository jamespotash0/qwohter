/** The dashboard's one box: type a question, or drop a manufacturer quote to start a proposal. */

import { useRef, useState } from 'react';
import { ArrowUp, Paperclip } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const CHIPS = ['What needs me today?', 'Proposals due this week', 'Which orders are late?'];

interface Props {
  onAsk: (text: string) => void;
  onFiles: (files: File[]) => void;
  thinking: boolean;
  uploading: boolean;
}

export function AskBox({ onAsk, onFiles, thinking, uploading }: Props) {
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

      <div className="flex flex-wrap gap-2">
        {CHIPS.map(c => (
          <button
            key={c}
            type="button"
            disabled={busy}
            onClick={() => send(c)}
            className="rounded-full border border-[var(--line)] px-3 py-1.5 text-sm text-[var(--content-header-text)] transition-colors hover:bg-[var(--accent-cream)] disabled:opacity-50"
          >
            {c}
          </button>
        ))}
      </div>
    </div>
  );
}
