/** Placeholder until the bid workspace lands. */

import { useParams } from 'react-router-dom';
import { PageContent } from '@/components/common/layout';
import { useBid } from '@/hooks/queries/useBids';

export default function BidWorkspacePage() {
  const { bidId } = useParams();
  const { data, error } = useBid(bidId);
  return (
    <PageContent
      showPageHeader
      title={data?.bid.name ?? 'Bid'}
      subtitle={data?.bid.bid_number ?? (error ? 'Could not load this bid.' : '')}
    >
      {null}
    </PageContent>
  );
}
