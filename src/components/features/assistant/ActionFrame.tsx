/** The frame of a proposed-action card: a cream header with icon and summary, then the body. */

import type { ReactNode } from 'react';
import type { Icon } from '@phosphor-icons/react';

export function ActionFrame({ icon: ActionIcon, summary, children }: { icon: Icon; summary: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg border border-[var(--line)] bg-white dark:bg-gray-900">
      <div className="flex items-center gap-2 border-b border-[var(--line)] bg-[var(--accent-cream)] px-4 py-2.5 dark:bg-white/5">
        <ActionIcon className="h-4 w-4 shrink-0 text-[var(--brand-coral-ink)]" weight="bold" aria-hidden />
        <p className="font-medium text-[var(--content-header-text)]">{summary}</p>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}
