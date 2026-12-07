/** One engine request at a time per proposal, held outside React so it survives leaving the workspace and coming back. */

export interface Slot { variationId: string; since: number }

const held = new Map<string, Slot & { done: Promise<void> }>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(l => l());

export const subscribeSlot = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const slotFor = (proposalId: string): Slot | undefined => held.get(proposalId);

/** Quote and version pairs an automatic write already started for, so a failure shows its error instead of looping after a remount. */
export const autoTried = new Set<string>();

/** Runs `fn` alone for this proposal. Anyone else asking meanwhile waits their turn (the Send dialog), or checks `slotFor` first (the tab). */
export async function holdSlot<T>(proposalId: string, variationId: string, fn: () => Promise<T>): Promise<T> {
  // No await between this check and `set`, so two waiters can't both get in.
  while (held.has(proposalId)) await held.get(proposalId)!.done;
  let release!: () => void;
  held.set(proposalId, { variationId, since: Date.now(), done: new Promise<void>(r => { release = r; }) });
  notify();
  try {
    return await fn();
  } finally {
    held.delete(proposalId);
    release();
    notify();
  }
}
