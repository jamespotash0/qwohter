/** React Query hooks for bids. Every mutation refreshes the bid it touched. */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  listBids,
  getBid,
  updateLine,
  confirmLine,
  acceptDifference,
  setDocumentKind,
  sendChat,
  applyProposal,
  rejectProposal,
  type BidDetail,
  type BidLinePatch,
  type BidDocument,
  type BidListRow,
} from '@/services/bidsService';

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

export const useSetDocumentKind = (bidId: string) =>
  useBidMutation(bidId, ({ id, kind }: { id: string; kind: BidDocument['kind'] }) => setDocumentKind(id, kind));

export const useSendChat = (bidId: string) => useBidMutation(bidId, (text: string) => sendChat(bidId, text));

// Apply changes the list's price range too, so refresh every bids query.
export function useApplyProposal(bidId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (messageId: string) => applyProposal(bidId, messageId),
    onSuccess: () => qc.invalidateQueries({ queryKey: bidKeys.all }),
  });
}

export const useRejectProposal = (bidId: string) => useBidMutation(bidId, (messageId: string) => rejectProposal(bidId, messageId));
