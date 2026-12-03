/** Bid workspace: files, lines and flags, with the pricing chat on the right. */

import { useMemo } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { PageContent } from '@/components/common/layout';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useBid } from '@/hooks/queries/useBids';
import { FilesPanel } from '@/components/features/bids/FilesPanel';
import { LinesPanel } from '@/components/features/bids/LinesPanel';
import { FlagsBar } from '@/components/features/bids/FlagsBar';
import { ChatPanel } from '@/components/features/bids/ChatPanel';
import { PricingSummary } from '@/components/features/bids/PricingSummary';
import { VersionMenu } from '@/components/features/bids/VersionMenu';
import { fmtCents } from '@shared/bid/money.ts';
import { price } from '@shared/bid/pricing.ts';
import { snapshotFrom } from '@shared/bid/snapshot.ts';
import type { Priced, PricingOp } from '@shared/bid/types.ts';

export default function BidWorkspacePage() {
  const { bidId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, error } = useBid(bidId);
  // The URL holds the picked variation so back/forward follows it. Sub-row numbers in the list (1001.2) are positional.
  const picked = searchParams.get('variation');
  const setPicked = (id: string) => setSearchParams(prev => { const n = new URLSearchParams(prev); n.set('variation', id); return n; });

  const variations = (data?.variations ?? []).filter(v => v.status !== 'archived');
  const current = variations.find(v => v.id === picked) ?? variations[0];
  const lines = (data?.lines ?? []).filter(l => l.variation_id === current?.id);
  const version = data?.versions.find(v => v.id === data.bid.current_version_id);
  const parent = data?.versions.find(v => v.id === version?.parent_id);
  // Live lines with the current version's ops, so line edits show before the next Apply.
  const priced = useMemo(
    () => price(snapshotFrom(data?.variations ?? [], data?.lines ?? []), (version?.ops ?? []) as PricingOp[]),
    [data?.variations, data?.lines, version?.ops]
  );
  const sells = new Map(
    priced.variations.flatMap(v => v.lines).filter(l => l.lineId).map(l => [l.lineId!, l.sellCents])
  );
  const cost = (id: string) =>
    (data?.lines ?? []).filter(l => l.variation_id === id).reduce((s, l) => s + (l.net_ext_cents ?? 0), 0);

  return (
    <PageContent
      showPageHeader
      title={data?.bid.name ?? 'Proposal'}
      subtitle={data?.bid.bid_number ?? (error ? 'Could not load this proposal.' : '')}
    >
      {error && <p className="text-sm text-red-600">{error.message}</p>}
      {data && (
        <TooltipProvider>
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              {variations.length > 0 && (
                <Tabs value={current?.id} onValueChange={setPicked}>
                  <TabsList>
                    {variations.map(v => (
                      <TabsTrigger key={v.id} value={v.id}>{v.name} {fmtCents(cost(v.id))}</TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
              )}
              <VersionMenu versions={data.versions} currentId={data.bid.current_version_id} />
            </div>
            <FlagsBar bidId={data.bid.id} documents={data.documents} lines={data.lines} fileNames={data.fileNames} />
            <div className="grid gap-6 xl:grid-cols-[260px_1fr_360px]">
              <FilesPanel
                bid={data.bid}
                documents={data.documents}
                fileNames={data.fileNames}
                variations={variations}
                current={current}
                currentHasLines={lines.length > 0}
              />
              <LinesPanel lines={lines} bidId={data.bid.id} sells={sells} />
              <div className="space-y-3 xl:sticky xl:top-4 xl:self-start">
                <PricingSummary
                  priced={priced}
                  variationId={current?.id}
                  previous={parent && { number: parent.number, totals: parent.totals as unknown as Priced }}
                />
                <ChatPanel bidId={data.bid.id} messages={data.messages} versions={data.versions} initialText={searchParams.get('ask') ?? undefined} />
              </div>
            </div>
          </div>
        </TooltipProvider>
      )}
    </PageContent>
  );
}
