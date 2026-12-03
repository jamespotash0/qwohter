/** Cost and sell lines for the selected variation; sells come from price() on the current version's ops. */

import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { LineRow } from './LineRow';
import type { BidLine } from '@/services/bidsService';

export function LinesPanel({ lines, bidId, sells }: { lines: BidLine[]; bidId: string; sells: Map<string, number> }) {
  if (!lines.length) return <p className="text-sm text-gray-500">No lines yet. Drop a manufacturer quote to add some.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Item</TableHead>
          <TableHead>Qty</TableHead>
          <TableHead>Unit cost</TableHead>
          <TableHead className="text-right">Cost</TableHead>
          <TableHead className="text-right">Sell</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map(l => <LineRow key={l.id} line={l} bidId={bidId} sell={sells.get(l.id)} />)}
      </TableBody>
    </Table>
  );
}
