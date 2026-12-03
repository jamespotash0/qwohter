/** Bid workspace: files, lines and flags. Chat joins in the right column later. */

import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { PageContent } from '@/components/common/layout';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useBid } from '@/hooks/queries/useBids';
import { FilesPanel } from '@/components/features/bids/FilesPanel';
import { LinesPanel } from '@/components/features/bids/LinesPanel';
import { FlagsBar } from '@/components/features/bids/FlagsBar';
import { fmtCents } from '@shared/bid/money.ts';

export default function BidWorkspacePage() {
  const { bidId } = useParams();
  const { data, error } = useBid(bidId);
  const [picked, setPicked] = useState<string>();

  const variations = (data?.variations ?? []).filter(v => v.status !== 'archived');
  const current = variations.find(v => v.id === picked) ?? variations[0];
  const lines = (data?.lines ?? []).filter(l => l.variation_id === current?.id);
  const cost = (id: string) =>
    (data?.lines ?? []).filter(l => l.variation_id === id).reduce((s, l) => s + (l.net_ext_cents ?? 0), 0);

  return (
    <PageContent
      showPageHeader
      title={data?.bid.name ?? 'Bid'}
      subtitle={data?.bid.bid_number ?? (error ? 'Could not load this bid.' : '')}
    >
      {error && <p className="text-sm text-red-600">{error.message}</p>}
      {data && (
        <TooltipProvider>
          <div className="space-y-4">
            {variations.length > 0 && (
              <Tabs value={current?.id} onValueChange={setPicked}>
                <TabsList>
                  {variations.map(v => (
                    <TabsTrigger key={v.id} value={v.id}>{v.name} {fmtCents(cost(v.id))}</TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            )}
            <FlagsBar bidId={data.bid.id} documents={data.documents} lines={data.lines} fileNames={data.fileNames} />
            <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
              <FilesPanel
                bid={data.bid}
                documents={data.documents}
                fileNames={data.fileNames}
                variations={variations}
                current={current}
                currentHasLines={lines.length > 0}
              />
              <LinesPanel lines={lines} bidId={data.bid.id} />
            </div>
          </div>
        </TooltipProvider>
      )}
    </PageContent>
  );
}
