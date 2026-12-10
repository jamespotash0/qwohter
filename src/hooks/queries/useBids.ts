/** React Query hooks for quoting-flow proposals. Every mutation refreshes the proposal it touched. */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  listBids,
  getBid,
  updateLine,
  confirmLine,
  acceptDifference,
  sendChat,
  applyProposal,
  rejectProposal,
  setBidStatus,
  startChangeOrder,
  finishChangeOrder,
  editDraftBid,
  type BidDetail,
  type BidLinePatch,
  type BidListRow,
} from '@/services/bidsService';

import { projectHubKeys } from '@/hooks/queries/useProjectHub';
import { invalidateQueries } from '@/lib/queryClient';

export type { Bid, BidListRow, BidDetail } from '@/services/bidsService';

export const bidKeys = {
  all: ['bids'] as const,
  list: (orgId: string) => [...bidKeys.all, 'list', orgId] as const,
  detail: (bidId: string) => [...bidKeys.all, 'detail', bidId] as const,
};

export function useBidsList(orgId?: string) {
  return useQuery<BidListRow[]>({
    queryKey: bidKeys.list(orgId ?? '__pending__'),
    enabled: !!orgId,
    staleTime: 30 * 1000,
    queryFn: () => listBids(orgId!),
  });
}

export function useBid(bidId?: string) {
  return useQuery<BidDetail>({
    queryKey: bidKeys.detail(bidId ?? '__pending__'),
    enabled: !!bidId,
    staleTime: 15 * 1000,
    queryFn: () => getBid(bidId!),
  });
}

function useBidMutation<V, R = void>(bidId: string, fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: bidKeys.detail(bidId) }),
  });
}

export const useUpdateLine = (bidId: string) =>
  useBidMutation(bidId, ({ id, patch }: { id: string; patch: BidLinePatch }) => updateLine(id, patch));

export const useConfirmLine = (bidId: string) => useBidMutation(bidId, (id: string) => confirmLine(id));

export const useAcceptDifference = (bidId: string) =>
  useBidMutation(bidId, ({ documentId, reason }: { documentId: string; reason: string }) =>
    acceptDifference(documentId, reason)
  );

export const useSendChat = (bidId: string) => useBidMutation(bidId, (m: { text: string; variationId?: string }) => sendChat(bidId, m.text, m.variationId));

// The name shows on both lists.
export function useRenameBid(bid: { id: string; organization_id: string | null }) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => editDraftBid(bid.organization_id ?? '', bid.id, { project_name: name }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: bidKeys.all }), qc.invalidateQueries({ queryKey: ['proposals'] })]),
  });
}

// Apply changes the list's price (and proposals.total_value), so refresh both lists.
export function useApplyProposal(bidId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (messageId: string) => applyProposal(bidId, messageId),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: bidKeys.all }), qc.invalidateQueries({ queryKey: ['proposals'] })]),
  });
}

// The status shows on both lists.
export function useSetBidStatus(bidId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (s: { status: Parameters<typeof setBidStatus>[1]; wonVariationId?: string }) => setBidStatus(bidId, s.status, s.wonVariationId),
    // Asking again is the dealer's call: a retry could lock a proposal someone just reopened.
    retry: false,
    onSuccess: (_, { status }) => {
      // Winning puts the job on the board.
      if (status === 'Won') invalidateQueries.allBoard();
      return Promise.all([qc.invalidateQueries({ queryKey: bidKeys.all }), qc.invalidateQueries({ queryKey: ['proposals'] })]);
    },
  });
}

// Both lists, and the job with its change orders.
function useChangeOrderMutation<V>(fn: (v: V) => Promise<void>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    retry: false,
    onSuccess: () => Promise.all([bidKeys.all, ['proposals'], projectHubKeys.all].map(queryKey => qc.invalidateQueries({ queryKey }))),
  });
}
export const useStartChangeOrder = (bidId: string) => useChangeOrderMutation((v: { title: string; requestedBy: string }) => startChangeOrder(bidId, v.title, v.requestedBy));
export const useFinishChangeOrder = () => useChangeOrderMutation((v: { id: string; approved: boolean; versionId: string | null }) => finishChangeOrder(v.id, v.approved, v.versionId));

export const useRejectProposal = (bidId: string) => useBidMutation(bidId, (messageId: string) => rejectProposal(bidId, messageId));
