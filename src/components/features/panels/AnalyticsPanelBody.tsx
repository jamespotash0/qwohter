// Analytics panel: four numbers and two small charts, from the same proposals the Analytics page reads.
import { useMemo } from 'react';
import { useUser } from '@/auth';
import { useCurrentOrganization } from '@/hooks/queries/useOrganization';
import { useProposals } from '@/hooks/queries/useProposals';
import { useBidsList } from '@/hooks/queries/useBids';
import { withAllQuoteDetails } from '@/utils/bidProposalRows';
import { filterMainVersionProposals, formatCurrency } from '@/utils/analyticsCalculations';
import { QuotedByMonth, StatusBars } from './AnalyticsPanelCharts';
import { PanelFooterLink } from './PanelFooterLink';

const NONE = '—';

export function AnalyticsPanelBody() {
  const user = useUser();
  const { organization } = useCurrentOrganization(user?.id ?? '');
  const { data: proposals = [], isLoading: rowsLoading } = useProposals(organization?.id);
  const { data: quoteDetails = [], isLoading: detailsLoading } = useBidsList(organization?.id);
  const isLoading = rowsLoading || detailsLoading;

  // Quote-flow rows carry their price on the variations, as on the Proposals page.
  const main = useMemo(() => filterMainVersionProposals(withAllQuoteDetails(proposals, quoteDetails)), [proposals, quoteDetails]);

  const stats = useMemo(() => {
    if (main.length === 0) return null;
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const thisMonth = (d?: string | null) => !!d && new Date(d) >= monthStart;
    const open = main.filter((p) => !p.archived && (p.status === 'Draft' || p.status === 'Submitted'));
    const won = main.filter((p) => p.status === 'Won').length;
    const decided = won + main.filter((p) => p.status === 'Rejected').length;
    return {
      pipeline: formatCurrency(open.reduce((sum, p) => sum + (p.total_value ?? 0), 0)),
      // Won over decided (won + rejected); open proposals haven't had their say.
      winRate: decided ? `${Math.round((won / decided) * 100)}%` : NONE,
      submitted: String(main.filter((p) => thisMonth(p.submitted_at)).length),
      wonThisMonth: String(main.filter((p) => p.status === 'Won' && thisMonth(p.won_at)).length),
    };
  }, [main]);

  const cells: [string, string][] = [
    ['Pipeline value', stats?.pipeline ?? NONE],
    ['Win rate', stats?.winRate ?? NONE],
    ['Submitted this month', stats?.submitted ?? NONE],
    ['Won this month', stats?.wonThisMonth ?? NONE],
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {isLoading ? (
          <p className="min-h-96 p-2 text-center text-sm text-[var(--content-muted-text)]">Loading…</p>
        ) : (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 overflow-hidden rounded-[var(--radius-menu)] border border-[var(--line)]">
              {cells.map(([label, value], i) => (
                <div key={label} className={`px-3 py-2 ${i % 2 ? 'border-l border-[var(--line)]' : ''} ${i > 1 ? 'border-t border-[var(--line)]' : ''}`}>
                  <dt className="text-xs text-[var(--content-muted-text)]">{label}</dt>
                  <dd className="text-lg font-semibold text-[var(--content-header-text)] tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <QuotedByMonth proposals={main} />
            <StatusBars proposals={main} />
          </div>
        )}
      </div>
      <PanelFooterLink to="/analytics">Open Analytics page</PanelFooterLink>
    </div>
  );
}
