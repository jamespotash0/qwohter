/** The proposal's status, read-only here: Won and Rejected are set from the Proposals table, Submitted by sending (design §21). */

import { StatusChip } from '@/components/common/backoffice';
import { bidStatusLabel } from '@/utils/bidProposalRows';

export function StatusBadge({ status }: { status: string }) {
  const label = bidStatusLabel(status);
  return (
    <StatusChip tone={label === 'Won' ? 'success' : label === 'Rejected' ? 'danger' : 'neutral'} dot>
      {label}
    </StatusChip>
  );
}
