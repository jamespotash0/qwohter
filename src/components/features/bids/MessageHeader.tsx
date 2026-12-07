/** Above the message box: which variation the next message is about, and which part of the document. */

import { X } from '@phosphor-icons/react';
import { blockHint, type Block } from './documentState';

interface Props {
  /** "1001.2 Modernfold"; null while a new variation waits for its quote. */
  name: string | null;
  part: Block | null;
  blocks: Block[];
  onPart: (b: Block | null) => void;
}

export function MessageHeader({ name, part, blocks, onPart }: Props) {
  const hint = part && blockHint(part);
  return (
    <div className="mb-3 space-y-1 px-1 text-xs text-[var(--content-muted-text)]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="min-w-0 truncate tabular-nums">{name ? `Working on ${name}` : 'Working on a new variation. Drop its quote to start.'}</span>
        {blocks.length > 0 && (
          <span className="flex min-w-0 items-center gap-2">
            <label htmlFor="doc-part">Change</label>
            {/* A list as well as clicking, so the keyboard reaches every part. */}
            <select
              id="doc-part"
              value={part?.id ?? ''}
              onChange={e => onPart(blocks.find(b => b.id === e.target.value) ?? null)}
              className={`h-8 w-40 min-w-0 truncate rounded-lg border px-2 text-xs text-[var(--content-header-text)] ${part ? 'border-[var(--brand-coral)] bg-[var(--accent-cream)]' : 'border-[var(--line)] bg-transparent'}`}
            >
              <option value="">Anything</option>
              {blocks.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
            </select>
            {part && <button type="button" aria-label="Change anything" onClick={() => onPart(null)} className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[var(--accent-cream)]"><X className="h-4 w-4" aria-hidden /></button>}
          </span>
        )}
      </div>
      {hint && <p>{hint}</p>}
    </div>
  );
}
