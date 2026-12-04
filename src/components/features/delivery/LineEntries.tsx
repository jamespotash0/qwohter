/** Free-text lines (what, how many) for shipments, receipts and site visits. */

import { Plus, X } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { LineEntry } from '@/lib/tracking';

export const blankLine = (): LineEntry => ({ description: '', quantity: '', damaged: '' });

interface LineEntriesProps {
  lines: LineEntry[];
  onChange: (lines: LineEntry[]) => void;
  quantityLabel: string;
  /** Receipts record damage beside the usable count. */
  withDamage?: boolean;
}

export function LineEntries({ lines, onChange, quantityLabel, withDamage = false }: LineEntriesProps) {
  const update = (index: number, patch: Partial<LineEntry>) =>
    onChange(lines.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  return (
    <div className="space-y-2">
      <div className="flex gap-2 px-0.5 text-xs uppercase tracking-wide text-gray-500">
        <span className="flex-1">Item</span>
        <span className="w-24">{quantityLabel}</span>
        {withDamage && <span className="w-24">Damaged</span>}
        <span className="w-8" />
      </div>
      {lines.map((line, index) => (
        <div key={index} className="flex items-center gap-2">
          <Input
            value={line.description}
            onChange={e => update(index, { description: e.target.value })}
            placeholder="e.g. Panels, track, stack doors"
            aria-label={`Line ${index + 1} description`}
            className="h-8 flex-1"
          />
          <Input
            type="number"
            min={0}
            value={line.quantity}
            onChange={e => update(index, { quantity: e.target.value })}
            aria-label={`Line ${index + 1} ${quantityLabel.toLowerCase()}`}
            className="h-8 w-24 tabular-nums"
          />
          {withDamage && (
            <Input
              type="number"
              min={0}
              value={line.damaged ?? ''}
              onChange={e => update(index, { damaged: e.target.value })}
              aria-label={`Line ${index + 1} damaged`}
              className="h-8 w-24 tabular-nums"
            />
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            aria-label={`Remove line ${index + 1}`}
            onClick={() => onChange(lines.filter((_, i) => i !== index))}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => onChange([...lines, blankLine()])}
      >
        <Plus className="mr-1.5 h-3.5 w-3.5" />
        Add line
      </Button>
    </div>
  );
}
