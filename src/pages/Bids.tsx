/** Bids list: every quote in progress, with its price range and what needs a look. */

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calculator, Plus, MagnifyingGlass } from '@phosphor-icons/react';
import { PageContent } from '@/components/common/layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DataTable, EmptyState, StatusChip, type DataColumn } from '@/components/common/backoffice';
import { useUser } from '@/auth';
import { useCurrentOrganization } from '@/hooks/queries';
import { useBidsList } from '@/hooks/queries/useBids';
import type { BidListRow } from '@/services/bidsService';
import { NewBidDropzone } from '@/components/features/bids/NewBidDropzone';

const STATUSES = ['all', 'draft', 'sent', 'won', 'lost', 'archived', 'change_order'] as const;

const money = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(
    cents / 100
  );

function priceRange(b: BidListRow) {
  if (b.minSellCents === null || b.maxSellCents === null) return '—';
  return b.minSellCents === b.maxSellCents
    ? money(b.minSellCents)
    : `${money(b.minSellCents)} – ${money(b.maxSellCents)}`;
}

const columns: DataColumn<BidListRow>[] = [
  {
    key: 'name',
    header: 'Bid',
    primary: true,
    render: b => (
      <div>
        <div className="font-medium">{b.name || 'Untitled bid'}</div>
        <div className="text-xs text-gray-500">{b.bid_number}</div>
      </div>
    ),
  },
  {
    key: 'variations',
    header: 'Variations',
    render: b => `${b.variationCount} variation${b.variationCount === 1 ? '' : 's'}`,
  },
  { key: 'price', header: 'Price', align: 'right', render: priceRange },
  {
    key: 'status',
    header: 'Status',
    render: b => (
      <StatusChip tone="neutral" size="sm">
        {b.status.replace('_', ' ')}
      </StatusChip>
    ),
  },
  {
    key: 'flags',
    header: '',
    render: b =>
      b.flagCount > 0 ? (
        <span className="text-amber-600">
          {b.flagCount} flag{b.flagCount === 1 ? '' : 's'}
        </span>
      ) : null,
  },
  {
    key: 'due',
    header: 'Due',
    render: b => (b.due_date ? new Date(b.due_date + 'T00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''),
  },
];

export default function BidsPage() {
  const user = useUser();
  const { organization } = useCurrentOrganization(user?.id ?? '');
  const orgId = organization?.id;
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('all');
  const [adding, setAdding] = useState(false);

  const { data: bids = [], isLoading } = useBidsList(orgId);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return bids.filter(
      b =>
        (status === 'all' || b.status === status) &&
        (!term || b.name.toLowerCase().includes(term) || b.bid_number.toLowerCase().includes(term))
    );
  }, [bids, search, status]);

  return (
    <PageContent
      showPageHeader
      title="Bids"
      subtitle="Manufacturer quotes in, priced proposals out."
      headerActions={
        <Button onClick={() => setAdding(a => !a)} disabled={!orgId}>
          <Plus className="mr-1.5 h-4 w-4" />
          New bid
        </Button>
      }
    >
      <div className="space-y-4">
        {adding && orgId && <NewBidDropzone orgId={orgId} />}

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <MagnifyingGlass className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by name or number"
              className="pl-9"
            />
          </div>
          <select
            value={status}
            onChange={e => setStatus(e.target.value as (typeof STATUSES)[number])}
            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            aria-label="Status"
          >
            {STATUSES.map(s => (
              <option key={s} value={s}>
                {s === 'all' ? 'All statuses' : s.replace('_', ' ')}
              </option>
            ))}
          </select>
        </div>

        <DataTable
          rows={filtered}
          columns={columns}
          getRowId={b => b.id}
          isLoading={isLoading}
          onRowClick={b => navigate(`/bids/${b.id}`)}
          empty={
            <EmptyState
              icon={Calculator}
              title={search || status !== 'all' ? 'No bid matches that' : 'No bids yet'}
              description="Drop a manufacturer quote and the lines are read and checked for you."
              action={!search && status === 'all' && <Button onClick={() => setAdding(true)}>Start a bid</Button>}
            />
          }
        />
      </div>
    </PageContent>
  );
}
