// A proposal's status as a chip that reads like a label and opens a menu on click.
import { Check, ChevronDown } from 'lucide-react';
import { StatusChip, TONE_SOLID, type Tone } from '@/components/common/backoffice';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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

interface ProposalStatusMenuProps {
  status: string;
  options: string[];
  onChange: (status: string) => void;
}

export function ProposalStatusMenu({ status, options, onChange }: ProposalStatusMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          onClick={e => e.stopPropagation()}
          className="inline-flex items-center gap-1 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Status: ${status}. Change status`}
        >
          <StatusChip tone={PROPOSAL_STATUS_TONES[status] ?? 'neutral'} size="sm">
            {status}
          </StatusChip>
          <ChevronDown className="h-3.5 w-3.5 text-gray-400 opacity-0 transition-opacity group-hover:opacity-100" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-40" onClick={e => e.stopPropagation()}>
        {options.map(option => {
          const tone = PROPOSAL_STATUS_TONES[option] ?? 'neutral';
          return (
            <DropdownMenuItem
              key={option}
              onSelect={() => option !== status && onChange(option)}
              className="gap-2"
            >
              <span className={cn('h-2 w-2 rounded-full', TONE_SOLID[tone])} />
              <span className="flex-1">{option}</span>
              {option === status && <Check className="h-4 w-4 text-[var(--content-muted-text)]" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
