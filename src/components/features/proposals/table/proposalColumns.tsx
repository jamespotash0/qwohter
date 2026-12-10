// Proposals table columns: every row is a quote that opens in its workspace.
import { createColumnHelper } from '@tanstack/react-table';
import { ChevronRight } from 'lucide-react';
import type { Proposal } from '@/services/proposalsService';
import { PROPOSAL_STATUS_TONES } from './components/ProposalStatusMenu';
import { ExportMenu } from '@/components/features/bids/ExportMenu';
import { StatusChip } from '@/components/common/backoffice';
import { groupKey } from '@/utils/proposalVersionGrouping';
import { formatTimestamp } from '@/lib/utils';

export const COLUMN_LABELS: Record<string, string> = {
  proposal_number: 'Proposal #',
  project_name: 'Project Name',
  client_name: 'Client',
  total_value: 'Total',
  status: 'Status',
  created_at: 'Created',
  actions: 'Actions',
};

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);

const columnHelper = createColumnHelper<Proposal>();

export const proposalColumns = (expanded: Record<string, boolean>, toggleExpandedRow: (key: string) => void) => [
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
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          {/* The keyboard's way in; the click itself is handled by the row. */}
          <button type="button" className="block rounded-sm tabular-nums text-sm font-medium text-[var(--content-header-text)] outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {getValue() || '—'}
          </button>
          {bidVariations > 0 && (
            <button
              onClick={(e) => { e.stopPropagation(); toggleExpandedRow(key); }}
              className="flex items-center gap-0.5 text-xs text-gray-400 hover:text-[var(--brand-coral-ink)] transition-colors"
              title={isExpanded ? 'Collapse variations' : `Show ${bidVariations} variations`}
            >
              <ChevronRight className={`w-3 h-3 transition-transform duration-200 ${isExpanded ? 'rotate-90' : ''}`} />
              <span className="hover:underline">{bidVariations} {bidVariations === 1 ? 'variation' : 'variations'}</span>
            </button>
          )}
        </div>
      );
    },
    size: 190, // number and "2 variations" on one line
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
    size: 140,
    enableSorting: false,
  }),
  columnHelper.accessor('created_at', {
    id: 'created_at',
    header: () => <span>Created</span>,
    cell: ({ row }) => (
      <div className="text-sm text-[var(--content-header-text)]">
        {row.original.created_at ? formatTimestamp(row.original.created_at) : '—'}
      </div>
    ),
    size: 110,
    enableSorting: true,
  }),
  columnHelper.display({
    id: 'actions',
    header: 'Actions',
    // Copies the document to an app; two or more variations pick one per app.
    cell: ({ row }) => {
      const proposal = row.original;
      return (
        <div onClick={e => e.stopPropagation()}>
          <ExportMenu
            compact proposalId={proposal.id} orgId={proposal.organization_id ?? ''}
            docs={proposal.variations?.length ? proposal.variations.map(v => ({ variationId: v.id, label: [v.number, v.name].filter(Boolean).join(' ') })) : [{}]}
          />
        </div>
      );
    },
    size: 60,
    enableSorting: false,
  }),
];
