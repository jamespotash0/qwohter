/** Proposal workspace, full screen: loads the proposal and opens the editor. */

import { useMemo } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { EditorHeader } from '@/components/features/bids/EditorHeader';
import { lockedDetail } from '@/components/features/bids/lockedDetail';
import { ProposalEditor } from '@/components/features/bids/ProposalEditor';
import { bidKeys, useBid } from '@/hooks/queries/useBids';
import { useRealtimeSubscription } from '@/lib/realtimeSubscriptions';
import { useTrackRecent } from '@/lib/recentItems';
import { toUserMessage } from '@/lib/userMessage';

/** One workspace per proposal: going from one to another must not carry a typed customer, draft or issue along. */
export default function BidWorkspacePage() {
  const { bidId } = useParams();
  return <Workspace key={bidId} bidId={bidId} />;
}

function Workspace({ bidId }: { bidId: string | undefined }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { data: detail, error } = useBid(bidId);
  const data = useMemo(() => detail && lockedDetail(detail), [detail]);
  // A customer's signature turns the proposal Won while it's open here.
  useRealtimeSubscription('proposals', bidKeys.detail(bidId ?? ''), { filter: `id=eq.${bidId}`, events: ['UPDATE'] }, !!bidId);
  useTrackRecent(data ? { href: `/bids/${data.bid.id}`, title: `${data.bid.proposal_number} ${data.bid.project_name ?? ''}`, kind: 'Proposal' } : null);
  // A direct link has no history to go back to.
  const back = () => (location.key === 'default' ? navigate('/proposals') : navigate(-1));

  return (
    // Covers the app shell: building a proposal gets the whole screen, with Back to leave.
    <div className="fixed inset-0 z-40 flex flex-col bg-[var(--content-bg)]">
      {data ? <ProposalEditor data={data} allVariations={detail!.variations} onBack={back} />
        : <EditorHeader title="Proposal" detail={error ? 'Could not load this proposal.' : 'Loading…'} onBack={back} />}
      {error && <p className="p-6 text-sm text-red-600">{toUserMessage(error.message)}</p>}
    </div>
  );
}
