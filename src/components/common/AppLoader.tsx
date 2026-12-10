/** The one full-screen loader. Every gate uses it, so checks that run back to back read as a single wait. */

import { QwohterMark } from '@/components/features/dashboard/QwohterMark';

export const AppLoader = () => (
  <div className="flex min-h-dvh w-full items-center justify-center bg-[var(--content-bg)]" role="status">
    <QwohterMark size={36} breathing />
    <span className="sr-only">Loading</span>
  </div>
);
