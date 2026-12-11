// The details in the task and project panels: label beside value, two columns unless told otherwise.
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

// Borderless until hovered: the panel reads as a list of properties, not a form.
export const field = 'w-auto max-w-full h-8 px-2 whitespace-nowrap text-sm rounded-[var(--radius-menu-item)] border-0 bg-transparent shadow-none hover:bg-gray-100 dark:hover:bg-white/5 transition-colors';

export function DetailRows({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn('mt-4 grid grid-cols-2 gap-x-6 gap-y-1', className)}>{children}</dl>;
}

export function Row({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 items-center gap-4', className)}>
      <dt className="w-20 shrink-0 whitespace-nowrap text-sm text-[var(--content-muted-text)]">{label}</dt>
      <dd className="-ml-2 flex min-w-0 flex-1 items-center">{children}</dd>
    </div>
  );
}
