/** The applied versions: what changed in each, its price, when and by whom. */

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { CaretDown } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { bidKeys } from '@/hooks/queries/useBids';
import { fetchProposalHistory } from '@/services/aiActivityService';
import type { BidVersion } from '@/services/bidsService';
import { fmtCents } from '@shared/bid/money.ts';
import type { Priced } from '@shared/bid/types.ts';

export function VersionMenu({ bidId, versions, currentId, variationId }: { bidId: string; versions: BidVersion[]; currentId: string | null; variationId?: string }) {
  const [open, setOpen] = useState(false);
  // Only names who applied each version, so the list never waits for it.
  const { data: history } = useQuery({ queryKey: [...bidKeys.detail(bidId), 'history'], queryFn: () => fetchProposalHistory(bidId), enabled: open, staleTime: 0 });
  const current = versions.find(v => v.id === currentId);
  if (!current) return null;
  const sell = (v: BidVersion) => (v.totals as unknown as Priced | null)?.variations?.find(x => x.variationId === variationId)?.sellCents;
  const by = (v: BidVersion) => { const e = history?.find(h => h.version_number === v.number); return e?.applied_by || e?.user_name; };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="h-10 gap-2 px-2">
          Version {current.number}
          <CaretDown className="h-4 w-4 text-[var(--content-muted-text)]" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-96 w-80 max-w-[calc(100vw-2rem)] overflow-y-auto p-0">
        <ol className="divide-y divide-[var(--line)]">
          {versions.map(v => (
            <li key={v.id} className="space-y-1 px-4 py-3 text-xs text-[var(--content-muted-text)]">
              <p className="flex justify-between gap-4 text-sm font-medium tabular-nums text-[var(--content-header-text)]">
                <span>Version {v.number}{v.id === currentId ? ' (latest)' : ''}</span>
                {sell(v) !== undefined && <span>{fmtCents(sell(v)!)}</span>}
              </p>
              {((v.diff as string[] | null) ?? []).map((d, i) => <p key={i}>{d}</p>)}
              <p>{[format(new Date(v.created_at), 'MMM d, h:mm a'), by(v)].filter(Boolean).join(', ')}</p>
            </li>
          ))}
        </ol>
      </PopoverContent>
    </Popover>
  );
}
