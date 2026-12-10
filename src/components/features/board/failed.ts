import * as Sentry from '@sentry/react';
import { toast } from '@/components/ui/sonner';

/** Runs a board action. On failure the user hears "Couldn't <what>", Sentry gets the cause, and it returns false. */
export async function attempt(what: string, run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (error) {
    Sentry.captureException(error, { tags: { action: what } });
    toast.error(`Couldn't ${what}. Please try again.`);
    return false;
  }
}
