/** Cost lines for the selected variation. Sell prices arrive with pricing. */

import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { LineRow } from './LineRow';
import type { BidLine } from '@/services/bidsService';

export function LinesPanel({ lines, bidId }: { lines: BidLine[]; bidId: string }) {
  if (!lines.length) return <p className="text-sm text-gray-500">No lines yet. Drop a manufacturer quote to add some.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Item</TableHead>
          <TableHead>Qty</TableHead>
          <TableHead>Unit cost</TableHead>
          <TableHead className="text-right">Cost</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map(l => <LineRow key={l.id} line={l} bidId={bidId} />)}
      </TableBody>
    </Table>
  );
}
