/** The proposal's status, read-only here: Won and Rejected are set from the Proposals table, Submitted by sending (design §21). */

import { StatusChip } from '@/components/common/backoffice';

export function StatusBadge({ status }: { status: string | null }) {
  const label = status || 'Draft';
  return (
    <StatusChip tone={label === 'Won' ? 'success' : label === 'Rejected' ? 'danger' : 'neutral'} dot>
      {label}
    </StatusChip>
  );
}
