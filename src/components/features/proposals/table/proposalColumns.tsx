// Proposals table columns: every row is a quote that opens in its workspace.
import { createColumnHelper } from '@tanstack/react-table';
import { ChevronRight, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CloudArrowUp } from '@phosphor-icons/react';
import type { Proposal } from '@/services/proposalsService';
import { PROPOSAL_STATUS_TONES } from './components/ProposalStatusMenu';
import { ExportItems } from '@/components/features/bids/ExportMenu';
import { StatusChip } from '@/components/common/backoffice';
import { groupKey } from '@/utils/proposalVersionGrouping';
import { formatTimestamp } from '@/lib/utils';

export const COLUMN_LABELS: Record<string, string> = {
  proposal_number: 'Proposal #',
  project_name: 'Project Name',
  client_name: 'Client',
  total_value: 'Total',
  client_company: 'Company',
  job_location: 'Location',
  status: 'Status',
  due_date: 'Bid due',
  created_at: 'Created',
  submitted_at: 'Sent',
  won_at: 'Won',
  updated_at: 'Updated',
  created_by_name: 'Created by',
  actions: 'Actions',
};

/** Off until turned on in the Columns menu, so the default table still fits a laptop screen. */
export const HIDDEN_BY_DEFAULT = { client_company: false, job_location: false, due_date: false, submitted_at: false, won_at: false, updated_at: false, created_by_name: false };

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);

const columnHelper = createColumnHelper<Proposal>();

type DateKey = 'due_date' | 'created_at' | 'submitted_at' | 'won_at' | 'updated_at';
const dateColumn = (key: DateKey) => columnHelper.accessor(key, {
  id: key,
  header: () => <span>{COLUMN_LABELS[key]}</span>,
  cell: ({ getValue }) => <div className="text-sm text-[var(--content-header-text)]">{formatTimestamp(getValue()) || '—'}</div>,
  size: 128,
  enableSorting: true,
  sortUndefined: 'last',
});

const textColumn = (key: 'client_company' | 'job_location' | 'created_by_name') => columnHelper.accessor(key, {
  id: key,
  header: () => <span>{COLUMN_LABELS[key]}</span>,
  cell: ({ getValue }) => <div className="truncate text-sm text-[var(--content-header-text)]" title={getValue() ?? undefined}>{getValue() || '—'}</div>,
  enableSorting: true,
});

export interface RowActions { onEdit: (p: Proposal) => void; onDelete?: (id: string) => void }

export const proposalColumns = (expanded: Record<string, boolean>, toggleExpandedRow: (key: string) => void, row: RowActions) => [
  columnHelper.display({
    id: 'select',
    header: ({ table }) => (
      <div className="flex items-center justify-center">
        <input
          type="checkbox"
          className="h-[18px] w-[18px] rounded border-[var(--line)] accent-[var(--brand-coral)] cursor-pointer"
          checked={table.getIsAllPageRowsSelected()}
          onChange={(e) => table.toggleAllPageRowsSelected(e.target.checked)}
        />
      </div>
    ),
    cell: ({ row }) => (
      <div className="flex items-center justify-center">
        <input
          type="checkbox"
          className="h-[18px] w-[18px] rounded border-[var(--line)] accent-[var(--brand-coral)] cursor-pointer"
          checked={row.getIsSelected()}
          onChange={(e) => { e.stopPropagation(); row.toggleSelected(e.target.checked); }}
          onClick={(e) => e.stopPropagation()}
        />
      </div>
    ),
    size: 40,
    enableSorting: false,
  }),
  columnHelper.accessor('proposal_number', {
    id: 'proposal_number',
    header: () => <span>Proposal #</span>,
    cell: ({ getValue, row }) => {
      const proposal = row.original;
      const key = groupKey(proposal);
      const isExpanded = expanded[key] === true;
      const bidVariations = proposal.variations?.length ?? 0;
      return (
        <div className="flex items-center gap-1 whitespace-nowrap">
          {/* The keyboard's way in; the click itself is handled by the row. */}
          <button type="button" className="block rounded-sm tabular-nums text-sm font-medium text-[var(--content-header-text)] outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {getValue() || '—'}
          </button>
          {bidVariations > 0 && (
            <button
              onClick={(e) => { e.stopPropagation(); toggleExpandedRow(key); }}
              className="flex items-center gap-0.5 text-xs text-gray-400 hover:text-[var(--brand-coral-ink)] transition-colors"
              title={isExpanded ? 'Collapse variations' : `Show ${bidVariations} ${bidVariations === 1 ? 'variation' : 'variations'}`}
              aria-label={isExpanded ? 'Collapse variations' : `Show ${bidVariations} ${bidVariations === 1 ? 'variation' : 'variations'}`}
            >
              <ChevronRight className={`w-3 h-3 transition-transform duration-200 ${isExpanded ? 'rotate-90' : ''}`} />
              <span className="tabular-nums">{bidVariations}</span>
            </button>
          )}
        </div>
      );
    },
    size: 128, // number, then a chevron and the variation count
    enableSorting: true,
  }),
  columnHelper.accessor('project_name', {
    id: 'project_name',
    header: () => <span>Project</span>,
    cell: ({ row }) => {
      const proposal = row.original;
      const projectName = proposal.project_name || '—';
      const jobLocation = proposal.job_location || '';
      return (
        <div className="space-y-0 min-w-0">
          <span className="text-sm text-[var(--content-header-text)] truncate block" title={projectName}>{projectName}</span>
          {jobLocation && (
            <div className="text-xs text-gray-500 truncate" title={jobLocation}>{jobLocation}</div>
          )}
        </div>
      );
    },
    size: 300,
    enableSorting: false,
  }),
  columnHelper.accessor('client_name', {
    id: 'client_name',
    header: () => <span>Client</span>,
    cell: ({ row }) => {
      const clientName = row.original.client_name || row.original.client_company || '—';
      return <div className="text-sm text-[var(--content-header-text)] truncate" title={clientName}>{clientName}</div>;
    },
    size: 200,
    enableSorting: false,
  }),
  textColumn('client_company'),
  textColumn('job_location'),
  columnHelper.accessor('total_value', {
    id: 'total_value',
    header: () => <span>Total</span>,
    cell: ({ row }) => {
      const proposal = row.original;
      const bidTotals = proposal.variations?.map(v => v.totalValue).filter((v): v is number => v != null) ?? [];
      if (bidTotals.length > 1) {
        const lo = Math.min(...bidTotals), hi = Math.max(...bidTotals);
        return (
          <div className="tabular-nums text-sm text-[var(--content-header-text)] truncate">
            {lo === hi ? formatCurrency(lo) : `${formatCurrency(lo)} – ${formatCurrency(hi)}`}
          </div>
        );
      }
      const total = proposal.total_value;
      return (
        <div className="tabular-nums text-sm text-[var(--content-header-text)]">
          {total != null ? formatCurrency(total) : '—'}
        </div>
      );
    },
    size: 220, // fits a range across variations
    enableSorting: true,
  }),
  columnHelper.accessor('status', {
    id: 'status',
    header: 'Status',
    // Status changes in the proposal's workspace, not here.
    cell: ({ row }) => {
      const status = row.original.status || 'Draft';
      return <StatusChip tone={PROPOSAL_STATUS_TONES[status] ?? 'neutral'} size="sm">{status}</StatusChip>;
    },
    size: 128,
    enableSorting: false,
  }),
  dateColumn('due_date'),
  dateColumn('created_at'),
  dateColumn('submitted_at'),
  dateColumn('won_at'),
  dateColumn('updated_at'),
  textColumn('created_by_name'),
  columnHelper.display({
    id: 'actions',
    header: 'Actions',
    // Edit, Copy to an app (two or more variations pick one per app), Delete.
    cell: ({ row: r }) => {
      const proposal = r.original;
      return (
        <div className="flex items-center" onClick={e => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="flex h-8 w-8 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-black/5 hover:text-gray-600" aria-label="Proposal actions">
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => row.onEdit(proposal)}>
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <CloudArrowUp className="mr-2 h-4 w-4" aria-hidden />
                  Copy to…
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <ExportItems
                    proposalId={proposal.id} orgId={proposal.organization_id ?? ''}
                    docs={proposal.variations?.length ? proposal.variations.map(v => ({ variationId: v.id, label: [v.number, v.name].filter(Boolean).join(' ') })) : [{}]}
                  />
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              {row.onDelete && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => row.onDelete?.(proposal.id)} className="text-red-600 focus:text-red-600">
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      );
    },
    size: 80, // fits the "Actions" header with its padding
    enableSorting: false,
  }),
];
