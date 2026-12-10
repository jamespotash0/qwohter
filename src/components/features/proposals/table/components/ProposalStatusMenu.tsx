// Proposal status tones and the menu row shared by status menus.
import { TONE_SOLID, type Tone } from '@/components/common/backoffice';
import { cn } from '@/lib/utils';

export const PROPOSAL_STATUS_TONES: Record<string, Tone> = {
  Draft: 'neutral',
  'Pending Approval': 'warn',
  Submitted: 'info',
  'On-Hold': 'warn',
  Won: 'success',
  Rejected: 'danger',
};

// One menu row: the status's colour dot and its name. Shared with the bulk-selection bar.
export function StatusOption({ status }: { status: string }) {
  return (
    <>
      <span className={cn('h-2 w-2 rounded-full', TONE_SOLID[PROPOSAL_STATUS_TONES[status] ?? 'neutral'])} />
      <span className="flex-1">{status}</span>
    </>
  );
}
