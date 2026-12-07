/**
 * React Query hooks for crews and site visits.
 *
 * Creating or completing a site visit moves the job's stage and activity, so it
 * invalidates the project hub as well as its own namespace.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/sonner';
import {
  getCrews,
  createCrew,
  updateCrew,
  createWorkOrder,
  getWorkOrdersForProject,
  getWorkOrderLines,
  completeWorkOrder,
  type Crew,
  type WorkOrder,
  type WorkOrderLine,
  type CreateWorkOrderInput,
  type WorkOrderLineInput,
  type LineCompletion,
} from '@/services/workOrdersService';
import { projectHubKeys } from './useProjectHub';
import { calendarQueryKeys } from './useCalendarEvents';

export type {
  Crew,
  WorkOrder,
  WorkOrderLine,
  WorkType,
  WorkOrderStatus,
} from '@/services/workOrdersService';

export const workOrderKeys = {
  all: ['work-orders'] as const,
  crews: (organizationId: string, includeInactive: boolean) =>
    [...workOrderKeys.all, 'crews', organizationId, includeInactive] as const,
  forProject: (projectId: string) =>
    [...workOrderKeys.all, 'project', projectId] as const,
  lines: (workOrderId: string) => [...workOrderKeys.all, 'lines', workOrderId] as const,
};

// ============================================================================
// Crews
// ============================================================================

export function useCrews(organizationId?: string, includeInactive = false) {
  return useQuery({
    queryKey: workOrderKeys.crews(organizationId ?? '__pending__', includeInactive),
    enabled: !!organizationId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Crew[]> => {
      if (!organizationId) return [];
      return getCrews(organizationId, includeInactive);
    },
  });
}

export function useCreateCrew() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof createCrew>[0]) => createCrew(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workOrderKeys.all });
    },
    onError: (error: unknown) =>
      toast.error('Could not add the crew member', {
        description: error instanceof Error ? error.message : 'Unknown error',
      }),
  });
}

export function useUpdateCrew() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      crewId,
      patch,
    }: {
      crewId: string;
      patch: Parameters<typeof updateCrew>[1];
    }) => updateCrew(crewId, patch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workOrderKeys.all });
    },
    onError: (error: unknown) =>
      toast.error('Could not update the crew member', {
        description: error instanceof Error ? error.message : 'Unknown error',
      }),
  });
}

// ============================================================================
// Site visits
// ============================================================================

export function useWorkOrdersForProject(projectId?: string) {
  return useQuery({
    queryKey: workOrderKeys.forProject(projectId ?? '__pending__'),
    enabled: !!projectId,
    staleTime: 30 * 1000,
    queryFn: async (): Promise<WorkOrder[]> => {
      if (!projectId) return [];
      return getWorkOrdersForProject(projectId);
    },
  });
}

export function useWorkOrderLines(workOrderId?: string) {
  return useQuery({
    queryKey: workOrderKeys.lines(workOrderId ?? '__pending__'),
    enabled: !!workOrderId,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<WorkOrderLine[]> => {
      if (!workOrderId) return [];
      return getWorkOrderLines(workOrderId);
    },
  });
}

/**
 * Create a site visit.
 *
 * A double-booking is rejected by the database, not by a check the UI remembers
 * to run, and it surfaces here as its own error so the dialog can say which
 * crew is unavailable rather than showing a constraint name.
 */
export function useCreateWorkOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      workOrder,
      lines,
    }: {
      workOrder: CreateWorkOrderInput;
      lines: WorkOrderLineInput[];
    }) => createWorkOrder(workOrder, lines),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workOrderKeys.all });
      queryClient.invalidateQueries({ queryKey: projectHubKeys.all });
      queryClient.invalidateQueries({ queryKey: calendarQueryKeys.all });
    },
  });
}

export function useCompleteWorkOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      workOrderId,
      lines,
    }: {
      workOrderId: string;
      lines: LineCompletion[];
    }) => completeWorkOrder(workOrderId, lines),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workOrderKeys.all });
      queryClient.invalidateQueries({ queryKey: projectHubKeys.all });
    },
  });
}
