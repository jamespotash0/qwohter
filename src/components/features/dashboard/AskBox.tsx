/** The composer: type a question, or drop or paste a manufacturer quote to start a proposal. */

import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ArrowUp, Paperclip } from '@phosphor-icons/react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const MAX_HEIGHT = 8 * 24; // 8 lines at leading-6

interface Props {
  onAsk: (text: string) => void;
  onFiles: (files: File[]) => void;
  thinking: boolean;
  uploading: boolean;
  /** Owned by the thread so a suggestion chip can open the file picker too. */
  picker: RefObject<HTMLInputElement | null>;
}

export function AskBox({ onAsk, onFiles, thinking, uploading, picker }: Props) {
  const [text, setText] = useState('');
  const [over, setOver] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const canSend = !!text.trim() && !thinking && !uploading;

  // Grow with the text up to 8 lines, then scroll inside.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);

  const send = () => {
    if (!canSend) return;
    onAsk(text.trim());
    setText('');
  };

  return (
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
        'rounded-3xl border bg-white px-4 pb-3 pt-4 shadow-[0_2px_12px_rgba(42,40,40,0.06)] transition-colors dark:bg-gray-900',
        over
          ? 'border-[var(--brand-coral)] bg-[var(--accent-cream)]'
          : 'border-[var(--line)] focus-within:border-transparent focus-within:ring-2 focus-within:ring-[color:color-mix(in_srgb,var(--brand-coral)_40%,transparent)]'
      )}
    >
      <textarea
        ref={area}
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
        className="block w-full resize-none bg-transparent px-1 text-base leading-6 text-[var(--content-header-text)] outline-none placeholder:text-[var(--content-muted-text)]"
      />
      <div className="mt-3 flex items-center justify-between">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Attach a manufacturer quote"
              disabled={uploading}
              onClick={() => picker.current?.click()}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--content-muted-text)] transition-colors hover:bg-[var(--accent-cream)] hover:text-[var(--content-header-text)] disabled:opacity-50"
            >
              <Paperclip className="h-5 w-5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-xs">Attach a manufacturer quote</TooltipContent>
        </Tooltip>
        <button
          type="button"
          aria-label="Send"
          disabled={!canSend}
          onClick={send}
          className={cn(
            'flex h-8 w-8 items-center justify-center rounded-full border transition-colors duration-200',
            canSend
              ? 'border-[var(--brand-coral)] bg-[var(--brand-coral)] text-[var(--accent-cream)] hover:border-[var(--brand-coral-ink)] hover:bg-[var(--brand-coral-ink)]'
              : 'border-[var(--line)] bg-[var(--accent-cream)] text-[var(--content-muted-text)]'
          )}
        >
          <ArrowUp className="h-4 w-4" weight="bold" />
        </button>
      </div>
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
  );
}
