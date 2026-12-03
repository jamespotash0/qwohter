/** Bulk table actions for the bid rows in a mixed selection. */

import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/sonner';
import { deleteBids, setBidsStatus } from '@/services/bidsService';
import { bidKeys } from '@/hooks/queries/useBids';
import { bidStatusFor, splitBulkIds } from '@/utils/bidProposalRows';

export function useBidBulkActions(bidIds: string[]) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: bidKeys.all });
  const split = (ids: string[]) => splitBulkIds(ids, bidIds);

  const deleteSelected = async (ids: string[]) => {
    if (!ids.length) return;
    try {
      await deleteBids(ids);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to delete proposals');
    }
    refresh();
  };

  const setStatus = async (ids: string[], label: string) => {
    const status = bidStatusFor(label);
    if (!ids.length || !status) return;
    try {
      await setBidsStatus(ids, status);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to update proposals');
    }
    refresh();
  };

  return { split, deleteSelected, setStatus };
}
