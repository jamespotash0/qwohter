/** Version button: the bid's applied versions with what changed in each. */

import { CaretDown } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { BidVersion } from '@/services/bidsService';

export function VersionMenu({ versions, currentId }: { versions: BidVersion[]; currentId: string | null }) {
  const current = versions.find(v => v.id === currentId);
  if (!current) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-10 w-full justify-between gap-2 sm:w-auto">
          Version {current.number}
          <CaretDown className="h-4 w-4 text-[var(--content-muted-text)]" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-96 w-80 overflow-y-auto">
        {versions.map(v => (
          <DropdownMenuItem key={v.id} className="flex-col items-start gap-0.5">
            <span className="font-medium">v{v.number}{v.id === currentId ? ' (current)' : ''}</span>
            {((v.diff as string[] | null) ?? []).map((d, i) => (
              <span key={i} className="text-xs text-[var(--content-muted-text)]">{d}</span>
            ))}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
