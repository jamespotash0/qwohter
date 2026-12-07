/** Sending a quote proposal, and the links already sent. */

import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { bidKeys } from '@/hooks/queries/useBids';
import { docKeys } from '@/hooks/queries/useProposalDocument';
import { contactsService } from '@/services/contactsService';
import { cancelLink, fetchSentLinks, prepareDocument, sendQuote } from '@/services/sendQuoteService';

// Under 'proposals' because that cache is never written to browser storage, and these rows hold signing links.
const sentKey = (proposalId: string) => ['proposals', 'sent-links', proposalId] as const;

export function useSentLinks(proposalId: string | undefined) {
  return useQuery({
    queryKey: sentKey(proposalId ?? ''),
    enabled: !!proposalId,
    queryFn: () => fetchSentLinks(proposalId!),
    staleTime: 0,
    // Signing links aren't in the realtime publication, so an open one is asked after.
    refetchInterval: q => (q.state.data?.some(l => ['Pending', 'Viewed'].includes(l.status)) ? 15_000 : false),
  });
}

export const useCustomer = (contactId: string | null) =>
  useQuery({ queryKey: ['contacts', 'detail', contactId], enabled: !!contactId, queryFn: () => contactsService.getContactById(contactId!) });

/** The document to send, asked for once per opening (`opened`) and variation. It may call the AI, so nothing repeats it unasked. */
export function useSendDocument(proposalId: string, variationId: string, opened: number | null) {
  const qc = useQueryClient();
  // The Document tab may be writing this one already; a second request would pay twice.
  const writing = useIsMutating({ predicate: m => {
    const v = m.state.variables as { proposalId?: string; variationId?: string } | undefined;
    return v?.proposalId === proposalId && v.variationId === variationId && !('renderId' in v);
  } });
  return useQuery({
    queryKey: ['send-document', proposalId, variationId, opened],
    enabled: opened !== null && !!variationId && !writing,
    queryFn: async () => {
      const { ready, saved } = await prepareDocument(proposalId, variationId);
      qc.setQueryData(docKeys.saved(proposalId, saved.variationId), saved);
      return ready;
    },
    staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
}

function useRefresh(proposalId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: bidKeys.detail(proposalId) });
    void qc.invalidateQueries({ queryKey: [...bidKeys.all, 'list'] });
    void qc.invalidateQueries({ queryKey: ['proposals'] });
  };
}

// Refreshed on failure too: a send whose answer got lost may still have gone out.
export function useSendQuote(proposalId: string) {
  const refresh = useRefresh(proposalId);
  return useMutation({ mutationFn: sendQuote, retry: false, onSettled: refresh });
}

export function useCancelLink(proposalId: string) {
  const refresh = useRefresh(proposalId);
  return useMutation({ mutationFn: cancelLink, retry: false, onSettled: refresh });
}
