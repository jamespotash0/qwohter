/** Sending a quote proposal, and the links already sent. */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { bidKeys } from '@/hooks/queries/useBids';
import { docKeys } from '@/hooks/queries/useProposalDocument';
import { holdSlot } from '@/services/documentSlot';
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
  const turn = `${variationId}:${opened}`;
  const [started, setStarted] = useState('');
  const query = useQuery({
    queryKey: ['send-document', proposalId, variationId, opened],
    enabled: opened !== null && !!variationId,
    queryFn: ({ signal }) => holdSlot(proposalId, variationId, async () => {
      // Closed, or another variation picked, while a draft ran: don't pay for a document nobody is waiting for.
      signal.throwIfAborted();
      setStarted(turn);
      const { ready, saved } = await prepareDocument(proposalId, variationId);
      const key = docKeys.saved(proposalId, saved.variationId);
      // A read that started earlier must not put the old document back.
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData(key, saved);
      return ready;
    }),
    staleTime: Infinity, gcTime: 0, ...ONCE, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  return { data: query.data, error: query.error, isFetching: query.isFetching, refetch: query.refetch, /** The document is still being written. */ waiting: query.isFetching && started !== turn };
}

function useRefresh(proposalId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: bidKeys.detail(proposalId) });
    void qc.invalidateQueries({ queryKey: [...bidKeys.all, 'list'] });
    void qc.invalidateQueries({ queryKey: ['proposals'] });
  };
}

// Never repeated, and never held back while offline to go out later by itself.
const ONCE = { retry: false, networkMode: 'always' } as const;

// Refreshed on failure too: a send whose answer got lost may still have gone out.
export function useSendQuote(proposalId: string) {
  const refresh = useRefresh(proposalId);
  return useMutation({ mutationFn: sendQuote, ...ONCE, onSettled: refresh });
}

export function useCancelLink(proposalId: string) {
  const refresh = useRefresh(proposalId);
  return useMutation({ mutationFn: cancelLink, ...ONCE, onSettled: refresh });
}
