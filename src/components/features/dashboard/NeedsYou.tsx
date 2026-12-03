/** Below the ask box: what needs the dealer, open proposals, and jobs in flight. */

import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from '@/components/ui/skeleton';
import { useBidsList, bidKeys } from '@/hooks/queries/useBids';
import { useProjects } from '@/hooks/queries/useBoard';
import { listBidBlockers } from '@/services/bidsService';
import { fmtCents } from '@shared/bid/money.ts';

const OPEN = ['draft', 'sent', 'change_order'];
const SHOWN = 6;

interface PendingProposal { id: string; project_name?: string | null; proposal_number?: string | null; status?: string | null }

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold text-[var(--content-header-text)]">{title}</h2>
      {children}
    </section>
  );
}

const muted = 'text-sm text-[var(--content-muted-text)]';
const rowLink = 'block rounded-md px-2 py-1.5 -mx-2 hover:bg-[var(--accent-cream)]';

function NeedsYouList({ orgId, proposals }: { orgId: string | undefined; proposals: PendingProposal[] }) {
  const blocked = useQuery({
    queryKey: [...bidKeys.all, 'blockers', orgId ?? '__pending__'],
    enabled: !!orgId,
    staleTime: 30 * 1000,
    queryFn: () => listBidBlockers(orgId!),
  });
  const pending = proposals.filter(p => p.status === 'Pending Approval');
  const items = [
    ...(blocked.data ?? []).map(({ bid, blockers }) => ({
      key: bid.id,
      href: `/bids/${bid.id}`,
      title: bid.name || bid.bid_number,
      note: `${bid.bid_number} · ${blockers.length} thing${blockers.length === 1 ? '' : 's'} to fix before it can go out`,
    })),
    ...pending.map(p => ({
      key: p.id,
      href: `/proposals/${p.id}/edit`,
      title: [p.project_name, p.proposal_number].find(Boolean) ?? 'Untitled proposal',
      note: 'Waiting for your approval',
    })),
  ];

  if (blocked.isLoading) return <Skeleton className="h-16 w-full" />;
  if (blocked.error) return <p className="text-sm text-red-600">{blocked.error.message}</p>;
  if (!items.length) return <p className={muted}>Nothing is waiting on you. Every open proposal is ready to send.</p>;
  return (
    <ul>
      {items.slice(0, SHOWN).map(i => (
        <li key={i.key}>
          <Link to={i.href} className={rowLink}>
            <span className="block font-medium text-[var(--content-header-text)]">{i.title}</span>
            <span className={muted}>{i.note}</span>
          </Link>
        </li>
      ))}
      {items.length > SHOWN && (
        <li className={`${muted} pt-1`}>
          And {items.length - SHOWN} more in <Link to="/proposals" className="text-[var(--brand-coral-ink)] hover:underline">Proposals</Link>.
        </li>
      )}
    </ul>
  );
}

function OpenProposals({ orgId }: { orgId: string | undefined }) {
  const { data = [], isLoading, error } = useBidsList(orgId);
  if (isLoading) return <Skeleton className="h-16 w-full" />;
  if (error) return <p className="text-sm text-red-600">{error.message}</p>;
  const open = data.filter(b => OPEN.includes(b.status));
  // Variations are alternatives, so a proposal counts once, as the range of its options.
  const low = open.reduce((s, b) => s + (b.minSellCents ?? 0), 0);
  const high = open.reduce((s, b) => s + (b.maxSellCents ?? 0), 0);
  const unpriced = open.filter(b => b.minSellCents === null).length;
  return (
    <Link to="/proposals" className={rowLink}>
      <span className="block text-2xl font-semibold tabular-nums text-[var(--content-header-text)]">{open.length}</span>
      <span className={muted}>
        {open.length === 0
          ? 'No open proposals.'
          : `${low === high ? fmtCents(low) : `${fmtCents(low)} to ${fmtCents(high)}`} in the pipeline`}
        {unpriced > 0 && `, ${unpriced} not priced yet`}
      </span>
    </Link>
  );
}

function JobsInFlight({ orgId }: { orgId: string | undefined }) {
  const { data = [], isLoading, error } = useProjects(orgId);
  if (isLoading) return <Skeleton className="h-16 w-full" />;
  if (error) return <p className="text-sm text-red-600">{error instanceof Error ? error.message : 'Could not load jobs.'}</p>;
  const today = new Date().toISOString().slice(0, 10);
  const late = data.filter(p => p.completion_date && p.completion_date.slice(0, 10) < today).length;
  return (
    <Link to="/project-board" className={rowLink}>
      <span className="block text-2xl font-semibold tabular-nums text-[var(--content-header-text)]">{data.length}</span>
      <span className={muted}>
        {data.length === 0 ? 'No jobs on the board.' : late ? `${late} past the target finish date` : 'All on schedule'}
      </span>
    </Link>
  );
}

export function NeedsYou({ orgId, proposals }: { orgId: string | undefined; proposals: PendingProposal[] }) {
  return (
    <div className="grid gap-8 lg:grid-cols-[2fr_1fr_1fr]">
      <Section title="Needs you">
        <NeedsYouList orgId={orgId} proposals={proposals} />
      </Section>
      <Section title="Open proposals">
        <OpenProposals orgId={orgId} />
      </Section>
      <Section title="Jobs in flight">
        <JobsInFlight orgId={orgId} />
      </Section>
    </div>
  );
}
