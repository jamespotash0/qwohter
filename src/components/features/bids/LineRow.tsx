/** One quote line on a single row; click to edit qty, unit cost or description. Review happens in the chat. */

import { useState } from 'react';
import { TableCell, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useUpdateLine } from '@/hooks/queries/useBids';
import { WarningCircle } from '@phosphor-icons/react';
import { fmtCents, extCents, toCents } from '@shared/bid/money.ts';
import { parseLineEdit } from './parseLineEdit';
import type { BidLine } from '@/services/bidsService';

const cents = (c: number | null) => (c === null ? '—' : fmtCents(c));

export function LineRow({ line, bidId, sell, locked }: { line: BidLine; bidId: string; sell?: number; locked: boolean }) {
  const update = useUpdateLine(bidId);
  const [editing, setEditing] = useState(false);
  const [desc, setDesc] = useState(line.description);
  const [qty, setQty] = useState(String(line.quantity));
  const [unit, setUnit] = useState(line.net_unit_cents === null ? '' : (line.net_unit_cents / 100).toFixed(2));
  const [error, setError] = useState<string | null>(null);
  const review = line.status === 'needs_review';
  const reprice = line.status === 'needs_reprice';

  async function save() {
    const parsed = parseLineEdit(desc, qty, unit);
    if ('error' in parsed) return setError(parsed.error);
    setError(null);
    try {
      await update.mutateAsync({ id: line.id, patch: parsed.patch });
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    }
  }

  const q = Number(qty);
  const u = toCents(unit);
  const preview = u === null || qty.trim() === '' || !Number.isFinite(q) || q <= 0 ? '—' : fmtCents(extCents(q, u));

  const edit = () => { if (!locked) setEditing(true); };
  const muted = 'text-[var(--content-muted-text)]';
  const pointer = locked ? '' : 'cursor-pointer';

  return (
    <>
      <TableRow className="group">
        {editing ? (
          <>
            <TableCell className={`whitespace-nowrap font-mono text-xs ${muted}`}>{line.part_number}</TableCell>
            <TableCell><Input className="h-8" value={desc} onChange={e => setDesc(e.target.value)} aria-label="Description" /></TableCell>
            <TableCell><Input className="ml-auto h-8 w-16 text-right" value={qty} onChange={e => setQty(e.target.value)} aria-label="Quantity" /></TableCell>
            <TableCell>
              <Input className="ml-auto h-8 w-28 text-right" value={unit} onChange={e => setUnit(e.target.value)} aria-label="Unit cost" placeholder="Unit cost" />
              <span className={`mt-1 block text-right text-xs ${muted}`}>{preview}</span>
            </TableCell>
            <TableCell className="space-x-1 whitespace-nowrap text-right">
              <Button size="sm" className="h-8" onClick={save} disabled={update.isPending}>Save</Button>
              <Button size="sm" variant="ghost" className="h-8" onClick={() => setEditing(false)}>Cancel</Button>
            </TableCell>
          </>
        ) : (
          <>
            <TableCell className={`${pointer} whitespace-nowrap font-mono text-xs ${muted}`} onClick={edit}>{line.part_number ?? '—'}</TableCell>
            <TableCell className={`max-w-0 ${pointer}`} onClick={edit}>
              <span className="flex items-center gap-2" title={[line.description, ...line.options].join('\n')}>
                {(review || reprice) && (
                  <WarningCircle
                    className={`h-4 w-4 shrink-0 ${reprice ? 'text-red-600' : 'text-amber-600'}`}
                    weight="fill"
                    aria-label={reprice ? 'Needs a new price' : 'Needs review in the chat'}
                  />
                )}
                <span className="truncate text-[var(--content-header-text)]">
                  {line.description}
                  {/* Configuration comes fixed from the manufacturer's quote, so it's shown, not chosen. */}
                  {line.options.length > 0 && <span className={muted}> · {line.options.join(', ')}</span>}
                </span>
              </span>
            </TableCell>
            <TableCell className={`${pointer} whitespace-nowrap text-right`} onClick={edit}>
              {line.quantity}{line.unit && <span className={muted}> {line.unit}</span>}
            </TableCell>
            <TableCell className={`${pointer} whitespace-nowrap text-right ${muted}`} onClick={edit} title={`${cents(line.net_unit_cents)} each`}>{cents(line.net_ext_cents)}</TableCell>
            <TableCell className="whitespace-nowrap text-right font-medium text-[var(--content-header-text)]">{cents(sell ?? null)}</TableCell>
          </>
        )}
      </TableRow>
      {error && (
        <TableRow><TableCell colSpan={5} className="text-sm text-red-600">{error}</TableCell></TableRow>
      )}
    </>
  );
}
