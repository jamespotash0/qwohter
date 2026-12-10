// "Add column" at the end of the board: a dashed button that opens a name and colour form.
import { useState } from 'react';
import { Plus, X } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { COLUMN_COLORS } from '@/lib/types/taskBoardColumns';

const firstColor = COLUMN_COLORS[0]?.value || '#94A3B8';

export function AddColumnCard({ onAdd, isPending }: { onAdd: (name: string, color: string) => Promise<boolean>; isPending: boolean }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState(firstColor);

  const reset = () => { setAdding(false); setName(''); setColor(firstColor); };
  const add = async () => {
    if (name.trim() && await onAdd(name.trim(), color)) reset();
  };

  if (!adding) {
    return (
      <div className="flex-shrink-0 w-72">
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="w-full h-10 px-4 text-left text-sm text-[var(--content-muted-text)] hover:bg-[var(--accent-cream)] rounded-lg transition-colors flex items-center gap-2 border-2 border-dashed border-[var(--line)] hover:border-[var(--content-muted-text)]"
        >
          <Plus className="w-4 h-4" />
          Add column
        </button>
      </div>
    );
  }

  return (
    <div className="flex-shrink-0 w-72 bg-[var(--accent-cream)] rounded-lg p-3 space-y-3">
      <Input
        aria-label="Column name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') add();
          if (e.key === 'Escape') reset();
        }}
        placeholder="Column name"
        className="h-8 text-sm"
        autoFocus
      />
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Column colour">
        {COLUMN_COLORS.map((c) => (
          <button
            key={c.value}
            type="button"
            role="radio"
            aria-checked={color === c.value}
            aria-label={c.label}
            onClick={() => setColor(c.value)}
            className={cn('w-6 h-6 rounded-full transition-all hover:scale-110', color === c.value && 'ring-2 ring-offset-1 ring-[var(--content-muted-text)]')}
            style={{ backgroundColor: c.value }}
          />
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={add} disabled={!name.trim() || isPending} className="flex-1 h-8">
          {isPending ? 'Adding…' : 'Add column'}
        </Button>
        <button type="button" aria-label="Cancel" onClick={reset} className="p-1.5 hover:bg-[var(--line)] rounded text-[var(--content-muted-text)]">
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
