/** React Query hooks for deliveries. Recording one moves the job's progress. */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  createReceipt,
  getReceipts,
  type CreateReceiptInput,
  type CreateReceiptLineInput,
} from '@/services/receiptsService';
import { projectHubKeys } from './useProjectHub';
import { shipmentKeys } from './useShipments';

export type { Receipt, ReceiptLine, ReceiptWithLines } from '@/services/receiptsService';

export const receiptKeys = {
  all: ['receipts'] as const,
  forProject: (projectId: string) => [...receiptKeys.all, 'project', projectId] as const,
};

export function useReceipts(projectId?: string) {
  return useQuery({
    queryKey: receiptKeys.forProject(projectId ?? '__pending__'),
    enabled: !!projectId,
    staleTime: 30 * 1000,
    queryFn: () => getReceipts(projectId!),
  });
}

export function useCreateReceipt() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      receipt,
      lines,
    }: {
      receipt: CreateReceiptInput;
      lines: CreateReceiptLineInput[];
    }) => createReceipt(receipt, lines),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: receiptKeys.all });
      queryClient.invalidateQueries({ queryKey: shipmentKeys.all });
      queryClient.invalidateQueries({ queryKey: projectHubKeys.all });
    },
  });
}
