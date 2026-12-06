// Compact table for the analytics cards: sticky cream header, hairline rows, tabular numbers right-aligned.
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface DataTableColumn {
  label: string;
  numeric?: boolean;
  truncate?: boolean;
}

export interface DataTableProps {
  columns: DataTableColumn[];
  rows: { key: string | number; cells: ReactNode[] }[];
  large?: boolean;
}

export const DataTable = ({ columns, rows, large = false }: DataTableProps) => {
  const pad = large ? 'px-4 py-3' : 'px-3 py-2';
  return (
    <div className="h-full overflow-auto rounded-md border border-[var(--line)]">
      <table className={cn('w-full', large ? 'text-base' : 'text-sm')}>
        <thead className="sticky top-0 bg-[var(--accent-cream)]">
          <tr>
            {columns.map((c) => (
              <th
                key={c.label}
                className={cn(pad, 'font-medium text-[var(--content-muted-text)]', c.numeric ? 'text-right' : 'text-left')}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--line)]">
          {rows.map((row) => (
            <tr key={row.key} className="hover:bg-[var(--content-table-row-hover)]">
              {row.cells.map((cell, i) => (
                <td
                  key={columns[i]?.label ?? i}
                  className={cn(
                    pad,
                    i === 0 ? 'font-medium text-[var(--content-header-text)]' : 'text-[var(--content-body-text)]',
                    columns[i]?.numeric && 'text-right tabular-nums',
                    columns[i]?.truncate && 'max-w-[10rem] truncate'
                  )}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
