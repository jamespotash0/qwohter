/** The frame of a proposed-action card: kept plain, a summary line over the body, so it reads as part of the reply. */

import type { ReactNode } from 'react';
import type { Icon } from '@phosphor-icons/react';

export function ActionFrame({ icon: ActionIcon, summary, children }: { icon: Icon; summary?: string; children: ReactNode }) {
  return (
    <div className="border-l-2 border-[var(--line)] pl-4">
      {summary && (
        <p className="mb-2 flex items-center gap-2 text-sm font-medium text-[var(--content-header-text)]">
          <ActionIcon className="h-4 w-4 shrink-0 text-[var(--content-muted-text)]" aria-hidden />
          {summary}
        </p>
      )}
      {children}
    </div>
  );
}
