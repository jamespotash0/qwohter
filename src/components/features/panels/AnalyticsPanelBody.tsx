// Analytics panel: four numbers at a glance, from the same proposals the Analytics page reads.
import { useMemo } from 'react';
import { useUser } from '@/auth';
import { useCurrentOrganization } from '@/hooks/queries/useOrganization';
import { useProposals } from '@/hooks/queries/useProposals';
import { useBidsList } from '@/hooks/queries/useBids';
import { withQuoteDetails } from '@/utils/bidProposalRows';
import { filterMainVersionProposals, formatCurrency } from '@/utils/analyticsCalculations';
import { PanelFooterLink } from './PanelFooterLink';

const NONE = '—';

export function AnalyticsPanelBody() {
  const user = useUser();
  const { organization } = useCurrentOrganization(user?.id ?? '');
  const { data: proposals = [], isLoading } = useProposals(organization?.id);
  const { data: quoteDetails = [] } = useBidsList(organization?.id);

  const stats = useMemo(() => {
    // Quote-flow rows carry their price on the variations, as on the Proposals page.
    const byId = new Map(quoteDetails.map((d) => [d.id, d]));
    const main = filterMainVersionProposals(proposals).map((p) => withQuoteDetails(p, byId.get(p.id)));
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
  }, [proposals, quoteDetails]);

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
          <p className="p-2 text-center text-sm text-[var(--content-muted-text)]">Loading…</p>
        ) : (
          <dl className="grid grid-cols-2 overflow-hidden rounded-[var(--radius-menu)] border border-[var(--line)]">
            {cells.map(([label, value], i) => (
              <div key={label} className={`px-3 py-3 ${i % 2 ? 'border-l border-[var(--line)]' : ''} ${i > 1 ? 'border-t border-[var(--line)]' : ''}`}>
                <dt className="text-xs text-[var(--content-muted-text)]">{label}</dt>
                <dd className="mt-1 text-lg font-semibold text-[var(--content-header-text)] tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {!isLoading && !stats && (
          <p className="mt-3 text-sm text-[var(--content-muted-text)]">Numbers appear once there are proposals.</p>
        )}
      </div>
      <PanelFooterLink to="/analytics">Open Analytics page</PanelFooterLink>
    </div>
  );
}
