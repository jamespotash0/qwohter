/** Numbered variation sub-rows under a bid's proposal row (1001.1 Fabric, 1001.2 Glass). */

import type { Table } from '@tanstack/react-table';
import { StatusChip } from '@/components/common/backoffice';
import type { Proposal } from '@/services/proposalsService';

const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export function BidVariationRows({ bid, table, onOpen }: {
  bid: Proposal;
  table: Table<Proposal>;
  onOpen: (variationId: string) => void;
}) {
  const status = bid.status ?? 'Draft';
  return (
    <>
      {(bid.variations ?? []).map(v => (
        <tr
          key={v.id}
          className="bg-gray-50/50 dark:bg-gray-800/50 hover:bg-gray-100/50 dark:hover:bg-gray-700/50 cursor-pointer"
          onClick={() => onOpen(v.id)}
        >
          {table.getVisibleLeafColumns().map(col => (
            <td key={col.id} className="px-3 py-1.5 text-[13.5px]" style={{ width: col.getSize() }}>
              {col.id === 'proposal_number' && (
                <span className="tabular-nums text-gray-500"><span className="text-gray-300 text-xs mr-1.5">└</span>{v.number}</span>
              )}
              {col.id === 'project_name' && <span className="truncate block" title={v.name}>{v.name}</span>}
              {col.id === 'total_value' && (
                <div className="text-right tabular-nums">{v.totalValue === null ? '—' : money(v.totalValue)}</div>
              )}
              {col.id === 'status' && (
                <StatusChip tone={status === 'Won' ? 'success' : status === 'Rejected' ? 'danger' : 'neutral'} size="sm" dot>{status}</StatusChip>
              )}
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
