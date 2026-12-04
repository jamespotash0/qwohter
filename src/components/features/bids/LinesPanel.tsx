/** The quote sheet for one variation: product lines from the files, then what the chat added (labor, freight, fees). */

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { fmtCents } from '@shared/bid/money.ts';
import type { PricedLine } from '@shared/bid/types.ts';
import { LineRow } from './LineRow';
import type { BidLine } from '@/services/bidsService';

interface Props {
  lines: BidLine[];
  bidId: string;
  sells: Map<string, number>;
  /** Priced lines with no bid line behind them. */
  added: PricedLine[];
  /** Won or rejected: read-only. */
  locked: boolean;
}

const head = 'h-9 whitespace-nowrap px-3 text-xs font-medium text-[var(--content-muted-text)]';

export function LinesPanel({ lines, bidId, sells, added, locked }: Props) {
  if (!lines.length) return <p className="text-sm text-[var(--content-muted-text)]">No lines yet. Drop a manufacturer quote in the chat to add some.</p>;
  return (
    <Table className="tabular-nums [&_td]:h-10 [&_td]:px-3 [&_td]:py-0">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className={`${head} w-24`}>Part</TableHead>
          <TableHead className={head}>Item</TableHead>
          <TableHead className={`${head} w-20 text-right`}>Qty</TableHead>
          <TableHead className={`${head} w-28 text-right`}>Cost</TableHead>
          <TableHead className={`${head} w-28 text-right`}>Sell</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map(l => <LineRow key={l.id} line={l} bidId={bidId} sell={sells.get(l.id)} locked={locked} />)}
        {added.length > 0 && (
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={5} className="!h-9 bg-[var(--accent-cream)] text-xs font-medium text-[var(--content-muted-text)]">Labor, Freight & Fees</TableCell>
          </TableRow>
        )}
        {added.map(l => (
          <TableRow key={l.key}>
            <TableCell />
            <TableCell className="max-w-0 truncate text-[var(--content-header-text)]" title={l.label}>{l.label}</TableCell>
            <TableCell />
            <TableCell className="whitespace-nowrap text-right text-[var(--content-muted-text)]">{fmtCents(l.costCents)}</TableCell>
            <TableCell className="whitespace-nowrap text-right font-medium text-[var(--content-header-text)]">{fmtCents(l.sellCents)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
