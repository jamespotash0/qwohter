/** The proposal's AI history: who asked for what, and the version or change it led to. Everyone on the team sees it. */

import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { bidKeys } from '@/hooks/queries/useBids';
import { fetchProposalHistory, type ProposalHistoryEntry } from '@/services/aiActivityService';
import type { BidVariation } from '@/services/bidsService';
import { fmtCents } from '@shared/bid/money.ts';

/** "Version 3, $171,900.00"; with several quotes each total is named, since they are alternatives. */
function versionSummary(e: Pick<ProposalHistoryEntry, 'version_number' | 'totals'>, variations: Pick<BidVariation, 'id' | 'name'>[]): string {
  const totals = (e.totals?.variations ?? []).map(t => ({ name: variations.find(v => v.id === t.variationId)?.name, sell: fmtCents(t.sellCents) }));
  const prices = totals.length > 1 ? totals.map(t => [t.name, t.sell].filter(Boolean).join(' ')) : totals.map(t => t.sell);
  return [`Version ${e.version_number}`, ...prices].join(', ');
}

function Result({ entry: e, variations }: { entry: ProposalHistoryEntry; variations: BidVariation[] }) {
  if (e.source === 'dashboard') return null;
  if (e.source === 'document') {
    return e.document_version !== null
      ? <p className="text-sm font-medium tabular-nums text-[var(--content-header-text)]">Document {e.document_version}</p>
      : <p className="text-sm text-[var(--content-muted-text)]">{e.state === 'failed' ? "The AI couldn't do it" : 'No change'}</p>;
  }
  if (e.version_number !== null) {
    return (
      <p className="text-sm font-medium tabular-nums text-[var(--content-header-text)]">
        {versionSummary(e, variations)}
        {e.applied_by && e.applied_by !== e.user_name && <span className="font-normal text-[var(--content-muted-text)]"> · applied by {e.applied_by}</span>}
      </p>
    );
  }
  const text = e.state === 'proposed' ? 'Suggested, not applied yet' : e.state === 'rejected' ? 'Suggested, not applied' : 'Answered, nothing changed';
  return <p className="text-sm text-[var(--content-muted-text)]">{text}</p>;
}

export function HistoryPanel({ bidId, variations }: { bidId: string; variations: BidVariation[] }) {
  // Under the proposal's own key, so a chat message or Apply refreshes it too.
  const { data, error, isLoading } = useQuery({ queryKey: [...bidKeys.detail(bidId), 'history'], queryFn: () => fetchProposalHistory(bidId), staleTime: 0 });
  if (error) return <p className="px-6 py-4 text-sm text-red-600">Could not load the history: {error.message}</p>;
  if (isLoading || !data) return <p className="px-6 py-4 text-sm text-[var(--content-muted-text)]">Loading…</p>;
  if (!data.length) return <p className="px-6 py-4 text-sm text-[var(--content-muted-text)]">Nothing yet. What your team asks the AI about this proposal shows up here.</p>;
  return (
    <ol className="divide-y divide-[var(--line)] px-6">
      {data.map(e => (
        <li key={e.id} className="space-y-1 py-4">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-sm font-medium text-[var(--content-header-text)]">{e.user_name}</span>
            <time dateTime={e.created_at} className="shrink-0 text-xs tabular-nums text-[var(--content-muted-text)]">{format(new Date(e.created_at), 'MMM d, h:mm a')}</time>
          </div>
          <p className="whitespace-pre-wrap break-words text-sm text-[var(--content-header-text)]">{e.prompt ?? 'Changed this from the dashboard assistant'}</p>
          <Result entry={e} variations={variations} />
          {e.changes.length > 0 && (
            <ul className="space-y-0.5 text-xs text-[var(--content-muted-text)]">{e.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
          )}
        </li>
      ))}
    </ol>
  );
}
