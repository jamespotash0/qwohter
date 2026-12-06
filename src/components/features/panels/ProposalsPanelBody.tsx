// Proposals panel: the org's proposals, searchable, each row opening the proposal.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, MagnifyingGlass } from '@phosphor-icons/react';
import { useUser } from '@/auth';
import { useCurrentOrganization } from '@/hooks/queries/useOrganization';
import { useProposals, type Proposal } from '@/hooks/queries/useProposals';
import { useBidsList } from '@/hooks/queries/useBids';
import { withQuoteDetails } from '@/utils/bidProposalRows';
import { filterMainVersionProposals } from '@/utils/analyticsCalculations';
import { StatusChip } from '@/components/common/backoffice';
import { PROPOSAL_STATUS_TONES } from '@/components/features/proposals/table/components/ProposalStatusMenu';
import { PanelFooterLink } from './PanelFooterLink';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const clientOf = (p: Proposal) => p.client_name ?? p.client_company ?? '';

export function ProposalsPanelBody() {
  const navigate = useNavigate();
  const user = useUser();
  const { organization } = useCurrentOrganization(user?.id ?? '', !!user?.id);
  const { data: proposals = [], isLoading } = useProposals(organization?.id);
  const { data: quoteDetails = [] } = useBidsList(organization?.id);
  const [query, setQuery] = useState('');

  // Same rows as the Proposals table: active main versions, quote rows priced from their variations.
  const rows = useMemo(() => {
    const byId = new Map(quoteDetails.map((d) => [d.id, d]));
    return filterMainVersionProposals(proposals.filter((p) => !p.archived)).map((p) => withQuoteDetails(p, byId.get(p.id)));
  }, [proposals, quoteDetails]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((p) => [p.proposal_number, p.project_name, clientOf(p)].some((f) => f?.toLowerCase().includes(q)));
  }, [rows, query]);

  const open = (p: Proposal) => navigate(p.source === 'bid' ? `/bids/${p.id}` : `/proposals/${p.id}/edit`);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-shrink-0 border-b border-[var(--line)] p-2">
        <label className="relative block">
          <MagnifyingGlass size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--content-muted-text)]" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search proposals…"
            aria-label="Search proposals"
            className="h-8 w-full rounded-[var(--radius-menu)] border border-[var(--line)] bg-[var(--content-bg)] pl-8 pr-2 text-sm text-[var(--content-body-text)] placeholder:text-[var(--content-muted-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-coral)]/40"
          />
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {isLoading ? (
          <p className="p-6 text-center text-sm text-[var(--content-muted-text)]">Loading proposals…</p>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-8 text-center">
            <FileText size={24} className="text-[var(--content-muted-text)]" aria-hidden />
            <p className="text-sm text-[var(--content-muted-text)]">
              {rows.length === 0 ? 'No proposals yet.' : `Nothing matches “${query.trim()}”.`}
            </p>
          </div>
        ) : (
          <ul>
            {visible.map((p) => (
              <li key={p.id}>
                <button
                  onClick={() => open(p)}
                  className="grid w-full grid-cols-[1fr_auto] gap-x-3 gap-y-1 border-b border-[var(--line)] px-4 py-2 text-left transition-colors hover:bg-[var(--accent-cream)] focus-visible:bg-[var(--accent-cream)] focus-visible:outline-none"
                >
                  <span className="min-w-0 truncate text-sm text-[var(--content-header-text)]">
                    <span className="mr-2 text-[var(--content-muted-text)] tabular-nums">{p.proposal_number}</span>
                    {p.project_name ?? 'Untitled project'}
                  </span>
                  <span className="text-right text-sm font-medium text-[var(--content-header-text)] tabular-nums">
                    {p.total_value ? money.format(p.total_value) : '—'}
                  </span>
                  <span className="min-w-0 truncate text-xs text-[var(--content-muted-text)]">{clientOf(p) ? clientOf(p) : 'No client'}</span>
                  <span className="justify-self-end">
                    <StatusChip tone={PROPOSAL_STATUS_TONES[p.status ?? 'Draft'] ?? 'neutral'} size="sm" dot>
                      {p.status ?? 'Draft'}
                    </StatusChip>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <PanelFooterLink to="/proposals">Open Proposals page</PanelFooterLink>
    </div>
  );
}
