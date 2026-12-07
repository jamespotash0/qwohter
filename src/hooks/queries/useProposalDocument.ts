/** The document for one variation. Replies are stored under the variation they were written for, so a slow reply can never show under another name. */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { bidKeys } from '@/hooks/queries/useBids';
import { fetchSavedDocument, fetchSigned, fetchStyleSaved, requestDocument, type EngineReply } from '@/services/proposalDocumentService';
import { isEditable, signedView, type SavedDocument, type Signed } from '@/components/features/bids/documentState';

type Args = Parameters<typeof requestDocument>[0];

export const docKeys = {
  saved: (proposalId: string, variationId: string, renderId = '') => [...bidKeys.detail(proposalId), 'document', variationId, renderId] as const,
  signed: (proposalId: string) => [...bidKeys.detail(proposalId), 'document-signed'] as const,
  style: (orgId: string) => ['proposal-style-saved', orgId] as const,
};

export function useProposalDocument(proposalId: string, variationId: string | undefined, orgId: string, status: string) {
  const qc = useQueryClient();
  const style = useQuery({ queryKey: docKeys.style(orgId), queryFn: () => fetchStyleSaved(orgId), staleTime: 30_000 });
  // A locked proposal shows what was signed, so it asks which render that was before reading any document.
  const locked = !isEditable(status);
  const signed = useQuery<Signed | null>({ queryKey: docKeys.signed(proposalId), enabled: locked, staleTime: 15_000, queryFn: () => fetchSigned(proposalId) });
  const view = signed.data !== undefined || !locked ? signedView(status, signed.data ?? null, variationId ?? '') : undefined;
  const renderId = view?.kind === 'signed' ? view.renderId : undefined;
  const saved = useQuery<SavedDocument | null>({
    queryKey: docKeys.saved(proposalId, variationId ?? '', renderId),
    enabled: !!variationId && !!view && view.kind !== 'elsewhere',
    staleTime: 15_000,
    queryFn: () => fetchSavedDocument(proposalId, variationId!, orgId, renderId),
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
  return { styleSaved: style.data, saved: view?.kind === 'elsewhere' ? null : view ? saved.data : undefined, view, signed: signed.data, savedError: saved.error ?? style.error ?? signed.error, write };
}
