/** The composer: type a question, or drop or paste a manufacturer quote to start a proposal. */

import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ArrowUp, Paperclip } from '@phosphor-icons/react';
import { cn } from '@/lib/utils';
import { useTypedPlaceholder } from './useTypedPlaceholder';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { UploadDialog } from './UploadDialog';

const MAX_HEIGHT = 8 * 24; // 8 lines at leading-6

interface Props {
  onAsk: (text: string) => void;
  onFiles: (files: File[]) => void;
  thinking: boolean;
  uploading: boolean;
  /** Owned by the thread so a suggestion chip can open the file picker too. */
  picker: RefObject<HTMLInputElement | null>;
  /** The text box, when something outside needs to focus it. */
  field?: RefObject<HTMLTextAreaElement | null>;
  /** Shown above the text, inside the box. */
  header?: ReactNode;
  placeholder?: string;
  attachLabel?: string;
  /** What the upload overlay says it takes. */
  attachHint?: string;
  /** File picker filter, e.g. "application/pdf". */
  accept?: string;
  /** Starting text; remount (key) to change it. */
  initialText?: string;
  /** Typed into the placeholder while the box is empty and unfocused; also turns off autofocus so they can show. */
  examples?: string[];
  /** Send works with no text, e.g. when files are attached. */
  ready?: boolean;
}

export function AskBox({
  onAsk, onFiles, thinking, uploading, picker, field, header,
  placeholder = 'Ask anything, or drop a manufacturer quote', attachLabel = 'Upload files or photos', attachHint = 'Documents, images, spreadsheets, and code files', accept, initialText = '', examples, ready = false,
}: Props) {
  const [text, setText] = useState(initialText);
  const [focused, setFocused] = useState(false);
  const typed = useTypedPlaceholder(examples, !focused && !text && !uploading);
  const [over, setOver] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  // Files from the overlay or its picker close the overlay first.
  const take = (files: File[]) => {
    setUploadOpen(false);
    onFiles(files);
  };
  const own = useRef<HTMLTextAreaElement>(null);
  const area = field ?? own;
  const canSend = (!!text.trim() || ready) && !thinking && !uploading;

  // Grow with the text up to 8 lines, then scroll inside.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [text, area]);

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
        'rounded-3xl border bg-white px-4 pb-3 pt-4 shadow-[0_2px_12px_rgba(42,40,40,0.06)] transition-[border-color,background-color,box-shadow] duration-300 ease-out focus-within:shadow-[0_10px_32px_rgba(238,108,77,0.14)] dark:bg-gray-900',
        over
          ? 'border-[var(--brand-coral)] bg-[var(--accent-cream)]'
          : 'border-[var(--line)] focus-within:border-transparent focus-within:ring-2 focus-within:ring-[color:color-mix(in_srgb,var(--brand-coral)_40%,transparent)]'
      )}
    >
      {header}
      <textarea
        ref={area}
        value={text}
        rows={1}
        autoFocus={!examples}
        aria-label={placeholder}
        placeholder={uploading ? 'Reading your files…' : typed ?? `${placeholder}…`}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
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
              aria-label={attachLabel}
              disabled={uploading}
              onClick={() => setUploadOpen(true)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--content-muted-text)] transition-colors hover:bg-[var(--accent-cream)] hover:text-[var(--content-header-text)] disabled:opacity-50"
            >
              <Paperclip className="h-5 w-5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-xs">{attachLabel}</TooltipContent>
        </Tooltip>
        <button
          type="button"
          aria-label="Send"
          disabled={!canSend}
          onClick={send}
          className={cn(
            'ask-press flex h-8 w-8 items-center justify-center rounded-full border transition-colors duration-200',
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
        accept={accept}
        hidden
        onChange={e => {
          if (e.target.files?.length) take(Array.from(e.target.files));
          e.target.value = '';
        }}
      />
      <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} onFiles={take} onChoose={() => picker.current?.click()} hint={attachHint} />
    </div>
  );
}
