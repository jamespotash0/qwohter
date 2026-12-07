/** Which AI-written documents this person has opened. A guard against sending one unread, not a permission. */

// Also kept in memory, so blocked storage asks again after a reload but never leaves anyone stuck.
const seen = new Set<string>();
const storageKey = (userId: string, variationId: string) => `document-opened:${userId}:${variationId}`;

/** `writtenId` is the render the AI wrote, which later refreshes by code share. Without it, only this page remembers. */
export function markOpened(userId: string, variationId: string, renderId: string, writtenId?: string) {
  seen.add(`${userId}:${renderId}`);
  if (!writtenId) return;
  seen.add(`${userId}:${writtenId}`);
  try { localStorage.setItem(storageKey(userId, variationId), writtenId); } catch { /* memory still has it */ }
}

export function wasOpened(userId: string, doc: { variationId: string; renderId: string; writtenId: string }): boolean {
  if (seen.has(`${userId}:${doc.renderId}`) || seen.has(`${userId}:${doc.writtenId}`)) return true;
  try { return localStorage.getItem(storageKey(userId, doc.variationId)) === doc.writtenId; } catch { return false; }
}

/** What a reload does; for tests. */
export const forgetInMemory = () => seen.clear();
