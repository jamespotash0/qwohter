// The details in the task and project panels: label beside value, two columns unless told otherwise.
import type React from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

// Borderless until hovered: the panel reads as a list of properties, not a form.
// No ring or fade when a select opens: the ring read as a thick box, and fading it in made the click feel late.
export const field = 'w-auto max-w-full h-8 px-2 whitespace-nowrap text-sm rounded-[var(--radius-menu-item)] border-0 bg-transparent shadow-none transition-none hover:bg-gray-100 dark:hover:bg-white/5 focus-visible:ring-0 focus-visible:bg-gray-100 data-[state=open]:ring-0 data-[state=open]:bg-gray-100 dark:focus-visible:bg-white/5 dark:data-[state=open]:bg-white/5';

// The project view's tabs: one add button and one empty state, so Tasks, Documents and Payments read alike.
export const addButton = 'h-8 gap-1.5 px-3 text-sm text-[var(--brand-coral-ink)] hover:bg-[var(--accent-cream)] hover:text-[var(--brand-coral-ink)]';

export function EmptyTab({ icon: Icon, text }: { icon: React.ElementType; text: string }) {
  return (
    <div className="py-6 text-center text-sm text-[var(--content-muted-text)]">
      <Icon className="mx-auto mb-2 h-6 w-6" />
      {text}
    </div>
  );
}

export function DetailRows({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn('mt-4 grid grid-cols-2 gap-x-6 gap-y-1', className)}>{children}</dl>;
}

export function Row({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-h-8 min-w-0 items-center gap-4', className)}>
      <dt className="w-20 shrink-0 whitespace-nowrap text-sm text-[var(--content-muted-text)]">{label}</dt>
      <dd className="-ml-2 flex min-w-0 flex-1 items-center">{children}</dd>
    </div>
  );
}
