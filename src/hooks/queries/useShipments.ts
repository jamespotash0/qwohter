/**
 * React Query hooks for shipments and carrier tracking.
 *
 * Recording a shipment moves the job's progress, so it invalidates the project
 * hub. A tracking refresh changes only carrier state, so it stays narrow: the
 * shipments panel refreshes on an interval.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/sonner';
import {
  createShipment,
  getShipments,
  getShipmentLines,
  getShipmentProgress,
  getOpenShipments,
  getShipmentProgressForOrg,
  getTrackingEvents,
  markManualDelivery,
  refreshTracking,
  detectCarrier,
  type CreateShipmentInput,
  type CreateShipmentLineInput,
  type Shipment,
  type ShipmentProgress,
} from '@/services/shipmentsService';
import { projectHubKeys } from './useProjectHub';
import { receiptKeys } from './useReceipts';

export type {
  Shipment,
  ShipmentLine,
  ShipmentProgress,
  ShipmentTrackingEvent,
} from '@/services/shipmentsService';

export const shipmentKeys = {
  all: ['shipments'] as const,
  forProject: (projectId: string) => [...shipmentKeys.all, 'project', projectId] as const,
  lines: (shipmentId: string) => [...shipmentKeys.all, 'lines', shipmentId] as const,
  events: (shipmentId: string) => [...shipmentKeys.all, 'events', shipmentId] as const,
  progress: (projectId: string) => [...shipmentKeys.all, 'progress', projectId] as const,
  open: (organizationId: string) => [...shipmentKeys.all, 'open', organizationId] as const,
};

export function useShipments(projectId?: string) {
  return useQuery({
    queryKey: shipmentKeys.forProject(projectId ?? '__pending__'),
    enabled: !!projectId,
    staleTime: 30 * 1000,
    queryFn: async (): Promise<Shipment[]> => {
      if (!projectId) return [];
      return getShipments(projectId);
    },
  });
}

export function useShipmentLines(shipmentId?: string) {
  return useQuery({
    queryKey: shipmentKeys.lines(shipmentId ?? '__pending__'),
    enabled: !!shipmentId,
    staleTime: 60 * 1000,
    queryFn: async () => {
      if (!shipmentId) return [];
      return getShipmentLines(shipmentId);
    },
  });
}

/** The carrier's scan history for one shipment. */
export function useTrackingEvents(shipmentId?: string) {
  return useQuery({
    queryKey: shipmentKeys.events(shipmentId ?? '__pending__'),
    enabled: !!shipmentId,
    staleTime: 60 * 1000,
    queryFn: async () => {
      if (!shipmentId) return [];
      return getTrackingEvents(shipmentId);
    },
  });
}

/** What each shipment claims to carry against what has been counted off it. */
export function useShipmentProgress(projectId?: string) {
  return useQuery({
    queryKey: shipmentKeys.progress(projectId ?? '__pending__'),
    enabled: !!projectId,
    staleTime: 30 * 1000,
    queryFn: async (): Promise<Record<string, ShipmentProgress>> => {
      if (!projectId) return {};
      return getShipmentProgress(projectId);
    },
  });
}

/**
 * Everything in the air across the organization.
 *
 * Refetched on an interval because this is the one screen someone leaves open
 * on a second monitor all morning, and a webhook that arrives while they are
 * looking at it should land on the page rather than wait for a manual reload.
 */
/**
 * Shipment progress across the organization, keyed by shipment id.
 *
 * Pairs with `useOpenShipments`: the shipments say where the freight is, this
 * says whether anybody has counted it. Without it a delivered shipment cannot
 * be told apart from a delivered shipment nobody opened, and the queue would
 * flag every arrival as uncounted.
 */
export function useShipmentProgressForOrg(organizationId?: string) {
  return useQuery({
    queryKey: [...shipmentKeys.all, 'progress-org', organizationId ?? '__pending__'],
    enabled: !!organizationId,
    staleTime: 60 * 1000,
    queryFn: async () => {
      if (!organizationId) return {};
      return getShipmentProgressForOrg(organizationId);
    },
  });
}

export function useOpenShipments(organizationId?: string) {
  return useQuery({
    queryKey: shipmentKeys.open(organizationId ?? '__pending__'),
    enabled: !!organizationId,
    staleTime: 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
    queryFn: async (): Promise<Shipment[]> => {
      if (!organizationId) return [];
      return getOpenShipments(organizationId);
    },
  });
}

export function useCreateShipment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      shipment,
      lines,
    }: {
      shipment: CreateShipmentInput;
      lines?: CreateShipmentLineInput[];
    }) => createShipment(shipment, lines ?? []),
    onSuccess: async (shipmentId, variables) => {
      queryClient.invalidateQueries({ queryKey: shipmentKeys.all });
      queryClient.invalidateQueries({ queryKey: projectHubKeys.all });

      // Registering is a network round trip to the provider and is allowed to
      // fail: the shipment is already recorded, the hourly poller will pick it
      // up, and a failed registration must not read as a failed save.
      if (variables.shipment.tracking_provider !== 'manual') {
        try {
          await refreshTracking(shipmentId, 'register');
          queryClient.invalidateQueries({ queryKey: shipmentKeys.all });
        } catch {
          console.warn('[useCreateShipment] Provider registration deferred to the poller');
        }
      }
    },
  });
}

/**
 * Record delivery on a carrier with nobody to ask.
 *
 * Invalidates receipts as well as shipments: 'delivered' with nothing counted
 * against it is what raises "landed, not counted", and that alarm is the reason
 * this action exists at all.
 */
export function useMarkManualDelivery() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      shipmentId,
      deliveredAt,
    }: {
      shipmentId: string;
      deliveredAt?: string | null;
    }) => markManualDelivery(shipmentId, deliveredAt === undefined ? new Date().toISOString() : deliveredAt),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: shipmentKeys.all });
      queryClient.invalidateQueries({ queryKey: receiptKeys.all });
    },
    onError: (error: unknown) =>
      toast.error('Could not record the delivery', {
        description: error instanceof Error ? error.message : 'Unknown error',
      }),
  });
}

/**
 * Ask the carrier now.
 *
 * The toast reports whether anything actually moved, because "refreshed" with
 * no further detail teaches people that the button does nothing.
 */
export function useRefreshTracking() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      shipmentId,
      action,
    }: {
      shipmentId: string;
      action?: 'register' | 'refresh';
    }) => refreshTracking(shipmentId, action ?? 'refresh'),
    onSuccess: result => {
      queryClient.invalidateQueries({ queryKey: shipmentKeys.all });
      // A delivered scan changes what the receiving screen should be showing.
      queryClient.invalidateQueries({ queryKey: receiptKeys.all });

      toast.success(
        result.status_changed ? 'Status changed' : 'Tracking up to date',
        {
          description: result.status_changed
            ? `Now ${result.status.replace(/_/g, ' ')}`
            : result.checkpoints_added > 0
              ? `${result.checkpoints_added} new scan${result.checkpoints_added === 1 ? '' : 's'}`
              : 'The carrier has nothing new to report',
        }
      );
    },
    onError: (error: unknown) =>
      toast.error('Could not reach the carrier', {
        description: error instanceof Error ? error.message : 'Unknown error',
      }),
  });
}

/** Carrier detection for a typed tracking number. Never throws. */
export function useDetectCarrier() {
  return useMutation({ mutationFn: (trackingNumber: string) => detectCarrier(trackingNumber) });
}
