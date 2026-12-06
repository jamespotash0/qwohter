// Card, search, header cell, selection, bulk bar and footer shared by the People and Companies tables; mirrors the Proposals table.

import type { ReactNode } from 'react';
import { ArrowUpDown, ChevronDown, ChevronUp, Download, Search, Trash2, X } from 'lucide-react';
import type { Tone } from '@/components/common/backoffice/tones';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export const tableCardClass =
  'border border-gray-200 bg-white dark:bg-[var(--content-card-bg)] dark:border-[var(--content-card-border)] shadow-sm overflow-hidden';
export const tableCardStyle = { borderRadius: 'var(--radius-quotes-table, 8px)' };
export const theadClass = 'sticky top-0 z-10 border-b border-[var(--line)] bg-[var(--table-header-bg)] dark:bg-[var(--content-card-bg)]';
export const tbodyClass = 'divide-y divide-[var(--content-table-border)]';
export const trClass = 'group transition-colors h-11 hover:bg-[var(--content-table-row-hover)]';
export const tdClass = 'px-3 py-1.5 text-[13.5px] text-[var(--content-header-text)]';
export const iconButtonClass = 'w-9 h-9 p-0 hover:bg-[var(--sidebar-nav-bg-hover)] dark:hover:bg-[var(--sidebar-nav-bg-hover)]';
export const primaryButtonClass = 'h-9 px-4 gap-2 bg-coral hover:bg-coral-dark text-white text-[14px] border-0 shadow-none';
// Contact and company types share the Proposals status chip; one tone per type.
export const typeTone = (type: string): Tone =>
  ({ Customer: 'success', Lead: 'warn', Prospect: 'warn', Vendor: 'info', Supplier: 'info', Manufacturer: 'info', Partner: 'info' } as Record<string, Tone>)[type] ?? 'neutral';
export const mutedDash = <span className="text-[var(--content-muted-text)]">-</span>;

export function TableToolbar({ children }: { children: ReactNode }) {
  return (
    <div className="flex shrink-0 items-center gap-2 py-4 px-4 bg-white dark:bg-[var(--content-card-bg)] border-b border-gray-200 dark:border-[var(--content-card-border)] min-h-[72px]">
      {children}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative flex-1 mr-2">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4 z-10" />
      <input
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={e => onChange(e.target.value)}
        className="w-full h-9 pl-10 pr-10 text-[13.5px] border border-gray-300 dark:border-[var(--input-border)] rounded-md focus:outline-none focus:ring-1 focus:ring-[var(--sidebar-icon-active)] focus:border-[var(--sidebar-icon-active)] dark:bg-[var(--input-bg)] dark:text-[var(--input-text)]"
      />
      {value && (
        <Button variant="ghost" size="sm" onClick={() => onChange('')} className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-6 p-0 rounded-full">
          <X className="w-3 h-3" />
        </Button>
      )}
    </div>
  );
}

interface HeadCellProps {
  children: ReactNode;
  width?: number | string;
  sortDir?: 'asc' | 'desc' | null; // null = sortable but inactive; undefined = not sortable
  onSort?: () => void;
}

export function HeadCell({ children, width, sortDir, onSort }: HeadCellProps) {
  const sortable = sortDir !== undefined;
  return (
    <th className="px-3 py-1 h-10 text-left text-sm font-semibold text-[var(--content-muted-text)] whitespace-nowrap group" style={{ width }}>
      <div
        className={`flex items-center gap-1 ${sortable ? 'cursor-pointer select-none hover:text-[var(--content-header-text)]' : ''}`}
        onClick={sortable ? onSort : undefined}
      >
        {children}
        {sortable &&
          (sortDir === 'asc' ? (
            <ChevronUp className="w-4 h-4 text-[var(--brand-coral-ink)]" />
          ) : sortDir === 'desc' ? (
            <ChevronDown className="w-4 h-4 text-[var(--brand-coral-ink)]" />
          ) : (
            <ArrowUpDown className="w-4 h-4 opacity-0 group-hover:opacity-60 transition-opacity" />
          ))}
      </div>
    </th>
  );
}

// Two lines in a cell: primary charcoal text, optional muted secondary.
export function CellText({ primary, secondary }: { primary: ReactNode; secondary?: ReactNode }) {
  const title = typeof primary === 'string' ? primary : undefined;
  return (
    <div className="min-w-0">
      <div className="truncate text-[13.5px] text-[var(--content-header-text)]" title={title}>{primary}</div>
      {secondary && (
        <div className="truncate text-[12px] leading-tight text-[var(--content-muted-text)]" title={typeof secondary === 'string' ? secondary : undefined}>
          {secondary}
        </div>
      )}
    </div>
  );
}

interface FooterProps {
  total: number;
  page: number; // zero-based
  pageSize: number;
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
}

export function TableFooter({ total, page, pageSize, onPage, onPageSize }: FooterProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : page * pageSize + 1;
  const to = Math.min((page + 1) * pageSize, total);
  const btn = 'h-8 w-8 p-0';
  return (
    <div className="flex shrink-0 items-center justify-between px-4 py-3 border-t border-gray-200 dark:border-[var(--content-card-border)]">
      <div className="text-[13.5px] text-gray-500">Showing {from} to {to} of {total} results</div>
      <div className="flex items-center gap-2">
        <Select value={String(pageSize)} onValueChange={v => onPageSize(Number(v))}>
          <SelectTrigger className="w-20 h-8 text-[13.5px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {[10, 20, 30, 50, 100].map(s => <SelectItem key={s} value={String(s)}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" className={btn} onClick={() => onPage(0)} disabled={page === 0} aria-label="First page">«</Button>
        <Button variant="outline" size="sm" className={btn} onClick={() => onPage(page - 1)} disabled={page === 0} aria-label="Previous page">‹</Button>
        <span className="text-[13.5px] text-gray-600 dark:text-gray-400 min-w-[80px] text-center">Page {page + 1} of {pages}</span>
        <Button variant="outline" size="sm" className={btn} onClick={() => onPage(page + 1)} disabled={page >= pages - 1} aria-label="Next page">›</Button>
        <Button variant="outline" size="sm" className={btn} onClick={() => onPage(pages - 1)} disabled={page >= pages - 1} aria-label="Last page">»</Button>
      </div>
    </div>
  );
}

/** The 18px selection checkbox used in both tables' header and rows. */
export function RowCheckbox({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <div className="flex items-center justify-center">
      <input
        type="checkbox"
        checked={checked}
        onChange={e => onChange(e.target.checked)}
        onClick={e => e.stopPropagation()}
        aria-label={label}
        className="h-[18px] w-[18px] cursor-pointer rounded border-[var(--line)] accent-[var(--brand-coral)]"
      />
    </div>
  );
}

/** Replaces the toolbar's filters while rows are selected. */
export function BulkBar({ count, onClear, onExport, onDelete, deleting }: {
  count: number; onClear: () => void; onExport: () => void; onDelete?: () => void; deleting?: boolean;
}) {
  return (
    <div className="flex h-9 items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--accent-cream)] pl-3 pr-1">
      <span className="mr-2 whitespace-nowrap text-[13.5px] font-medium text-[var(--content-header-text)]">{count} selected</span>
      <Button variant="ghost" size="sm" onClick={onClear} className="h-7 px-2 text-[13px] text-[var(--content-header-text)] hover:bg-[var(--accent-cream)] hover:text-[var(--brand-coral-ink)]">
        <X className="mr-1 h-3 w-3" />
        Clear
      </Button>
      <Button variant="ghost" size="sm" onClick={onExport} className="h-7 px-2 text-[13px] text-[var(--content-header-text)] hover:bg-white/60 hover:text-[var(--content-header-text)]" title="Export selected">
        <Download className="mr-1.5 h-4 w-4" />
        Export
      </Button>
      {onDelete && (
        <Button variant="outline" size="sm" onClick={onDelete} disabled={deleting} className="h-7 border-red-300 px-2 text-[13px] text-red-700 hover:bg-red-50 hover:text-red-700">
          <Trash2 className="mr-1.5 h-4 w-4" />
          {deleting ? 'Deleting...' : 'Delete'}
        </Button>
      )}
    </div>
  );
}

/** Downloads rows as a dated CSV. */
export function downloadCsv(filename: string, headers: string[], rows: string[][]) {
  if (!rows.length) return;
  const csv = [headers.join(','), ...rows.map(r => r.map(c => `"${(c ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  link.download = `${filename}_${new Date().toISOString().split('T')[0]}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}
