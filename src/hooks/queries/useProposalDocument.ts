/** The document for one variation. Replies are stored under the variation they were written for, so a slow reply can never show under another name. */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { bidKeys } from '@/hooks/queries/useBids';
import { fetchCompanyName, fetchSavedDocument, fetchStyleSaved, requestDocument, type EngineReply } from '@/services/proposalDocumentService';
import type { SavedDocument } from '@/components/features/bids/documentState';

type Args = Parameters<typeof requestDocument>[0];

export const docKeys = {
  saved: (proposalId: string, variationId: string) => [...bidKeys.detail(proposalId), 'document', variationId] as const,
  style: (orgId: string) => ['proposal-style-saved', orgId] as const,
};

export function useProposalDocument(proposalId: string, variationId: string | undefined, orgId: string) {
  const qc = useQueryClient();
  const style = useQuery({ queryKey: docKeys.style(orgId), queryFn: () => fetchStyleSaved(orgId), staleTime: 30_000 });
  const company = useQuery({ queryKey: ['organization-name', orgId], queryFn: () => fetchCompanyName(orgId), staleTime: 300_000 });
  const saved = useQuery<SavedDocument | null>({
    queryKey: docKeys.saved(proposalId, variationId ?? ''),
    enabled: !!variationId,
    staleTime: 15_000,
    queryFn: () => fetchSavedDocument(proposalId, variationId!, orgId),
  });
  const write = useMutation<EngineReply, Error, Args>({
    // A model call is never repeated behind the dealer's back; Retry is theirs to press.
    retry: false,
    mutationFn: async (args) => {
      const reply = await requestDocument(args);
      // Keyed by the variation the engine answered for, not the one on screen now.
      qc.setQueryData(docKeys.saved(proposalId, reply.variationId), reply satisfies SavedDocument);
      return reply;
    },
    // History reads under the same key; the document itself is already in the cache.
    onSuccess: () => qc.invalidateQueries({ queryKey: bidKeys.detail(proposalId), predicate: q => q.queryKey[3] !== 'document' }),
  });
  // Not shown until the dealer's name is known, or the print step could not tell their signature line from the customer's.
  return { styleSaved: style.data, saved: company.data === undefined ? undefined : saved.data, company: company.data ?? '', savedError: saved.error ?? style.error ?? company.error, write };
}
