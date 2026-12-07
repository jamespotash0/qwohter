/** What needs the dealer before sending, as a chat card: confirm lines, accept file differences, reprice. */

import { useState } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAcceptDifference, useConfirmLine } from '@/hooks/queries/useBids';
import { fmtCents } from '@shared/bid/money.ts';
import { documentBlockers } from '@shared/bid/blockers.ts';
import type { SourceRef } from '@shared/bid/types.ts';
import { checkOf, docName, type BidDocument, type BidLine } from '@/services/bidsService';
import { QwohterMark } from '@/components/features/dashboard/QwohterMark';

interface Props {
  bidId: string;
  documents: BidDocument[];
  lines: BidLine[];
  fileNames: Record<string, string>;
  quoteLabel: (variationId: string | null) => string | null;
  /** From a send attempt (not priced, unapplied changes); null when nobody tried to send. */
  sendIssues: string[] | null;
  onSeeLines: () => void;
}

export function ReviewCard({ bidId, documents, lines, fileNames, quoteLabel, sendIssues, onSeeLines }: Props) {
  const confirm = useConfirmLine(bidId);
  const accept = useAcceptDifference(bidId);
  const [accepting, setAccepting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const docFlags = documents.flatMap(d => {
    const c = checkOf(d);
    return c && !c.ok && !c.accepted_by && c.flags.length ? [{ d, flags: c.flags }] : [];
  });
  // Files that failed, and quotes that gave no lines: nothing to click, they need re-uploading or removing.
  const unread = documentBlockers(documents.map(d => ({ ...d, name: docName(d, fileNames) })), lines.filter(l => !l.removed_at));
  const review = lines.filter(l => l.status === 'needs_review' && !l.removed_at);
  const reprice = lines.filter(l => l.status === 'needs_reprice' && !l.removed_at);
  const extra = sendIssues ?? [];
  if (!docFlags.length && !review.length && !reprice.length && !unread.length && !extra.length) return null;

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
  }

  const acceptIt = (id: string) => {
    if (!reason.trim()) return setError('Say why the difference is fine.');
    run(async () => {
      await accept.mutateAsync({ documentId: id, reason: reason.trim() });
      setAccepting(null);
      setReason('');
    });
  };

  return (
    <div className="flex gap-3">
    <QwohterMark className="mt-0.5 shrink-0" />
    <div className="min-w-0 flex-1 space-y-3">
      <p className="text-sm text-[var(--content-header-text)]">
        {sendIssues ? "I didn't send it. Fix these first, then send again:" : 'A few things to check before this goes out:'}
      </p>
      <ul className="divide-y divide-[var(--line)] rounded-2xl border border-amber-300 bg-amber-50/60 dark:bg-amber-950/20">
        {[...extra, ...unread].map(m => (
          <li key={m} className="flex gap-2 px-4 py-3 text-sm text-[var(--content-header-text)]">
            <WarningCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden />
            {m}
          </li>
        ))}
        {docFlags.map(({ d, flags }) => (
          <li key={d.id} className="space-y-2 px-4 py-3 text-sm">
            <Item title={docName(d, fileNames)} quote={quoteLabel(d.variation_id)}>
              {flags.map((f, i) => <p key={i}>{f.message}</p>)}
            </Item>
            {accepting === d.id ? (
              <div className="flex gap-2">
                <Input autoFocus value={reason} onChange={e => setReason(e.target.value)} placeholder="Why is this fine?" aria-label="Reason" className="h-8 bg-white" />
                <Button size="sm" onClick={() => acceptIt(d.id)} disabled={accept.isPending}>Accept</Button>
                <Button size="sm" variant="ghost" onClick={() => setAccepting(null)}>Cancel</Button>
              </div>
            ) : (
              <Button size="sm" variant="outline" className="bg-white" onClick={() => { setAccepting(d.id); setError(null); }}>Accept Difference</Button>
            )}
          </li>
        ))}
        {review.map(l => {
          const src = l.source_ref as SourceRef | null;
          return (
            <li key={l.id} className="flex items-start gap-3 px-4 py-3 text-sm">
              <Item title={l.description} quote={quoteLabel(l.variation_id)}>
                <p className="tabular-nums">
                  {l.quantity}{l.unit ? ` ${l.unit}` : ''} · {l.net_ext_cents === null ? 'no cost' : fmtCents(l.net_ext_cents)}
                  {l.part_number ? ` · ${l.part_number}` : ''}
                </p>
                {(!!src?.quote || !!src?.page) && (
                  <p className="truncate" title={src.quote ?? undefined}>{src.page ? `Page ${src.page}` : ''}{src.page && src.quote ? ': ' : ''}{src.quote ? `"${src.quote}"` : ''}</p>
                )}
              </Item>
              <Button size="sm" className="shrink-0" onClick={() => run(() => confirm.mutateAsync(l.id))} disabled={confirm.isPending}>Confirm</Button>
            </li>
          );
        })}
        {reprice.map(l => (
          <li key={l.id} className="flex items-start gap-3 px-4 py-3 text-sm">
            <Item title={l.description} quote={quoteLabel(l.variation_id)}>
              <p>Needs a new manufacturer price. Fix its cost in the lines, or drop the updated quote here.</p>
            </Item>
            <Button size="sm" variant="outline" className="shrink-0" onClick={onSeeLines}>See lines</Button>
          </li>
        ))}
      </ul>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
    </div>
  );
}

function Item({ title, quote, children }: { title: string; quote: string | null; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 gap-2">
      <WarningCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden />
      <div className="min-w-0 flex-1 space-y-0.5 text-[var(--content-muted-text)]">
        <p className="flex items-baseline gap-2 font-medium text-[var(--content-header-text)]">
          <span className="truncate whitespace-nowrap" title={title}>{title}</span>
          {quote && <span className="shrink-0 text-xs font-normal tabular-nums text-[var(--content-muted-text)]">{quote}</span>}
        </p>
        {children}
      </div>
    </div>
  );
}
