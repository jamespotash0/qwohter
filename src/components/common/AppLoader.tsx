/** The one full-screen loader. Every gate uses it, so checks that run back to back read as a single wait. */

import { CircleNotch } from '@phosphor-icons/react';

export const AppLoader = () => (
  <div className="flex min-h-dvh w-full flex-col items-center justify-center gap-4 bg-[var(--content-bg)]" role="status">
    <CircleNotch className="h-8 w-8 animate-spin text-coral" aria-hidden />
    <p className="text-sm text-[var(--content-muted-text)]">Loading…</p>
  </div>
);
