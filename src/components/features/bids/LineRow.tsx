/** One bid line: read view with source hover and sell, inline edit of qty / unit cost / description. */

import { useState } from 'react';
import { TableCell, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useUpdateLine, useConfirmLine } from '@/hooks/queries/useBids';
import { Badge } from '@/components/ui/badge';
import { fmtCents, extCents, toCents } from '@shared/bid/money.ts';
import { parseLineEdit } from './parseLineEdit';
import type { BidLine } from '@/services/bidsService';
import type { SourceRef } from '@shared/bid/types.ts';

const cents = (c: number | null) => (c === null ? '—' : fmtCents(c));

export function LineRow({ line, bidId, sell }: { line: BidLine; bidId: string; sell?: number }) {
  const update = useUpdateLine(bidId);
  const confirm = useConfirmLine(bidId);
  const [editing, setEditing] = useState(false);
  const [desc, setDesc] = useState(line.description);
  const [qty, setQty] = useState(String(line.quantity));
  const [unit, setUnit] = useState(line.net_unit_cents === null ? '' : (line.net_unit_cents / 100).toFixed(2));
  const [error, setError] = useState<string | null>(null);
  const review = line.status === 'needs_review';
  const reprice = line.status === 'needs_reprice';
  const src = line.source_ref as SourceRef | null;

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

  async function confirmIt() {
    setError(null);
    try {
      await confirm.mutateAsync(line.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not confirm.');
    }
  }

  const q = Number(qty);
  const u = toCents(unit);
  const preview = u === null || qty.trim() === '' || !Number.isFinite(q) || q <= 0 ? '—' : fmtCents(extCents(q, u));

  const row = (
    <TableRow className={review ? 'bg-amber-50 dark:bg-amber-950/30' : reprice ? 'bg-red-50 dark:bg-red-950/30' : undefined}>
      {editing ? (
        <>
          <TableCell><Input value={desc} onChange={e => setDesc(e.target.value)} aria-label="Description" /></TableCell>
          <TableCell><Input className="w-20" value={qty} onChange={e => setQty(e.target.value)} aria-label="Quantity" /></TableCell>
          <TableCell><Input className="w-28" value={unit} onChange={e => setUnit(e.target.value)} aria-label="Unit cost" /></TableCell>
          <TableCell className="text-right">{preview}</TableCell>
          <TableCell />
          <TableCell className="space-x-1 whitespace-nowrap">
            <Button size="sm" onClick={save} disabled={update.isPending}>Save</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </TableCell>
        </>
      ) : (
        <>
          <TableCell className="cursor-pointer" onClick={() => setEditing(true)}>
            {line.part_number && <span className="mr-2 text-xs text-gray-500">{line.part_number}</span>}
            {line.description}
          </TableCell>
          <TableCell className="cursor-pointer" onClick={() => setEditing(true)}>{line.quantity}{line.unit ? ` ${line.unit}` : ''}</TableCell>
          <TableCell className="cursor-pointer" onClick={() => setEditing(true)}>{cents(line.net_unit_cents)}</TableCell>
          <TableCell className="text-right">{cents(line.net_ext_cents)}</TableCell>
          <TableCell className="text-right">{cents(sell ?? null)}</TableCell>
          <TableCell>
            {reprice && <Badge variant="destructive">Needs new price</Badge>}
            {review && (
              <Button size="sm" variant="outline" onClick={confirmIt} disabled={confirm.isPending}>Confirm</Button>
            )}
          </TableCell>
        </>
      )}
    </TableRow>
  );

  return (
    <>
      {review && (src?.quote || src?.page) ? (
        <Tooltip>
          <TooltipTrigger asChild>{row}</TooltipTrigger>
          <TooltipContent className="max-w-sm">
            {src.page ? `Page ${src.page}` : ''}
            {src.page && src.quote ? ': ' : ''}
            {src.quote}
          </TooltipContent>
        </Tooltip>
      ) : (
        row
      )}
      {error && (
        <TableRow><TableCell colSpan={6} className="text-sm text-red-600">{error}</TableCell></TableRow>
      )}
    </>
  );
}
