/** Tell the AI what to change: the whole document, or the part clicked in it. Enter sends. */

import { forwardRef } from 'react';
import { PaperPlaneTilt } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { blockHint, type Block } from './documentState';

interface Props {
  blocks: Block[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  text: string;
  onText: (t: string) => void;
  onSend: () => void;
  busy: boolean;
}

export const DocumentEditBar = forwardRef<HTMLTextAreaElement, Props>(function DocumentEditBar({ blocks, selected, onSelect, text, onText, onSend, busy }, ref) {
  const block = blocks.find(b => b.id === selected);
  const hint = block && blockHint(block);
  const send = () => { if (text.trim() && !busy) onSend(); };
  return (
    <div className="sticky bottom-0 z-10 space-y-2 border-t border-[var(--line)] bg-[var(--content-bg)] px-4 py-3 md:px-6 lg:static">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label htmlFor="doc-part" className="text-xs text-[var(--content-muted-text)]">Change</label>
        {/* A list as well as clicking, so the keyboard reaches every part. */}
        <select
          id="doc-part"
          value={selected ?? ''}
          onChange={e => onSelect(e.target.value || null)}
          className="h-8 max-w-full rounded border border-[var(--line)] bg-white px-2 text-xs text-[var(--content-header-text)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-coral)]/40"
        >
          <option value="">The whole document</option>
          {blocks.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
        </select>
        {selected && <button type="button" onClick={() => onSelect(null)} className="text-xs text-[var(--content-muted-text)] underline-offset-2 hover:underline">Clear (Esc)</button>}
      </div>
      {hint && <p className="text-xs text-[var(--content-muted-text)]">{hint}</p>}
      <div className="flex items-end gap-2">
        <Textarea
          ref={ref}
          value={text}
          onChange={e => onText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') onSelect(null);
            else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
          }}
          rows={2}
          maxLength={4000}
          aria-label="What to change"
          placeholder={selected ? 'Change this…' : 'Change the document…'}
          className="min-h-0 flex-1 resize-none rounded border-[var(--line)]"
        />
        <Button size="sm" className="h-10 gap-2" onClick={send} disabled={busy || !text.trim()}>
          <PaperPlaneTilt className="h-4 w-4" aria-hidden /> {busy ? 'Working…' : 'Send'}
        </Button>
      </div>
    </div>
  );
});
