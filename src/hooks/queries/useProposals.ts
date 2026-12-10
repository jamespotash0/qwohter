/**
 * React Query Hooks for Proposals
 *
 * Server state management for proposals.
 * Wraps the proposals service with React Query for caching and mutations.
 *
 * Usage:
 * ```typescript
 * const { data: proposals } = useProposals(organizationId);
 * const { data: proposal } = useProposal(proposalId);
 * ```
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchProposals,
  fetchProposalById,
  deleteProposal,
  updateProposalStatus,
  archiveProposal,
  unarchiveProposal,
  type Proposal,
} from '@/services/proposalsService';
import { useRealtimeSubscription } from '@/lib/realtimeSubscriptions';
import { trackEvent } from '@/lib/analytics';

// ============================================================================
// Query Keys
// ============================================================================

export const proposalQueryKeys = {
  all: ['proposals'] as const,
  lists: () => [...proposalQueryKeys.all, 'list'] as const,
  list: (organizationId: string, filters?: { status?: string }) =>
    [...proposalQueryKeys.lists(), organizationId, filters] as const,
  details: () => [...proposalQueryKeys.all, 'detail'] as const,
  detail: (id: string) => [...proposalQueryKeys.details(), id] as const,
};

// ============================================================================
// Query Hooks
// ============================================================================

/**
 * Hook: Fetch all proposals for an organization
 */
export function useProposals(
  organizationId: string | undefined,
  filters?: { status?: string },
  enabled: boolean = true
) {
  const queryKey = proposalQueryKeys.list(organizationId || '__no_org__', filters);

  // Set up realtime subscription for proposals
  useRealtimeSubscription(
    'proposals',
    queryKey,
    { filter: organizationId ? `organization_id=eq.${organizationId}` : undefined },
    !!organizationId && enabled
  );

  return useQuery({
    queryKey,
    queryFn: () => {
      if (!organizationId) return [];
      return fetchProposals(organizationId, filters);
    },
    enabled: !!organizationId && enabled,
    staleTime: 0, // Always fetch fresh data - realtime handles cache updates
  });
}

/**
 * Hook: Fetch a single proposal by ID
 */
export function useProposal(proposalId: string | undefined, enabled: boolean = true) {
  const queryKey = proposalQueryKeys.detail(proposalId || '__no_id__');

  // Set up realtime subscription for this specific proposal
  useRealtimeSubscription(
    'proposals',
    queryKey,
    { filter: proposalId ? `id=eq.${proposalId}` : undefined },
    !!proposalId && enabled
  );

  return useQuery({
    queryKey,
    queryFn: () => {
      if (!proposalId) return null;
      return fetchProposalById(proposalId);
    },
    enabled: !!proposalId && enabled,
    staleTime: 0, // Always fetch fresh data - realtime handles cache updates
  });
}

// ============================================================================
// Mutation Hooks
// ============================================================================

/**
 * Hook: Delete a proposal
 */
export function useDeleteProposal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteProposal,
    // Optimistic update for instant UI feedback
    onMutate: async (proposalId: string) => {
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: proposalQueryKeys.lists() });

      // Snapshot the previous value
      const previousLists = queryClient.getQueriesData({ queryKey: proposalQueryKeys.lists() });

      // Optimistically remove the proposal from all lists
      queryClient.setQueriesData(
        { queryKey: proposalQueryKeys.lists() },
        (old: Proposal[] | undefined) => {
          if (!old) return old;
          return old.filter((proposal) => proposal.id !== proposalId);
        }
      );

      // Return context with the snapshotted value
      return { previousLists };
    },
    // If mutation fails, roll back to the previous value
    onError: (_err, _variables, context) => {
      if (context?.previousLists) {
        context.previousLists.forEach(([queryKey, data]) => {
          queryClient.setQueryData(queryKey, data);
        });
      }
    },
    onSuccess: () => {
      trackEvent('proposal_deleted');
    },
    // Always refetch after error or success to ensure server state
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: proposalQueryKeys.lists(),
      });
    },
  });
}

/**
 * Hook: Update proposal status with optimistic updates
 */
export function useUpdateProposalStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      proposalId,
      status,
    }: {
      proposalId: string;
      status: string;
    }) => {
      return updateProposalStatus(proposalId, status);
    },
    // Optimistic update for instant UI feedback
    onMutate: async ({ proposalId, status }) => {
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: proposalQueryKeys.lists() });

      // Snapshot the previous value
      const previousLists = queryClient.getQueriesData({ queryKey: proposalQueryKeys.lists() });

      // Optimistically update to the new value
      queryClient.setQueriesData(
        { queryKey: proposalQueryKeys.lists() },
        (old: Proposal[] | undefined) => {
          if (!old) return old;
          return old.map((proposal) =>
            proposal.id === proposalId ? { ...proposal, status } : proposal
          );
        }
      );

      // Return context with the snapshotted value
      return { previousLists };
    },
    // If mutation fails, roll back to the previous value
    onError: (_err, _variables, context) => {
      if (context?.previousLists) {
        context.previousLists.forEach(([queryKey, data]) => {
          queryClient.setQueryData(queryKey, data);
        });
      }
    },
    onSuccess: (_data, { status }) => {
      trackEvent('proposal_status_changed', { status });
    },
    // Always refetch after error or success to ensure server state
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: proposalQueryKeys.lists(),
      });
    },
  });
}

/**
 * Hook: Archive a proposal
 */
export function useArchiveProposal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: archiveProposal,
    onSuccess: () => {
      trackEvent('proposal_archived');
      queryClient.invalidateQueries({
        queryKey: proposalQueryKeys.lists(),
      });
    },
  });
}

/**
 * Hook: Unarchive a proposal
 */
export function useUnarchiveProposal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: unarchiveProposal,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: proposalQueryKeys.lists(),
      });
    },
  });
}

// Re-export types
export type { Proposal };
