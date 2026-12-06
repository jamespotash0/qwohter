/** Past dashboard chats, per org and browser. */

import { differenceInCalendarDays } from 'date-fns';

export interface SavedChat<T> { id: string; title: string; at: number; turns: T[] }

const MAX = 20;
const key = (orgId: string) => `qwohter:chats:${orgId}`;

// ponytail: localStorage, so per device; move to a table if chats should follow the user.
export function readChats<T>(orgId: string | undefined): SavedChat<T>[] {
  if (!orgId) return [];
  try {
    return JSON.parse(localStorage.getItem(key(orgId)) ?? '[]');
  } catch {
    return [];
  }
}

function write<T>(orgId: string, chats: SavedChat<T>[]) {
  try {
    localStorage.setItem(key(orgId), JSON.stringify(chats.slice(0, MAX)));
  } catch {
    /* storage blocked or full: history just doesn't keep */
  }
}

export function saveChat<T>(orgId: string, chat: SavedChat<T>) {
  write(orgId, [chat, ...readChats<T>(orgId).filter(c => c.id !== chat.id)]);
}

export function deleteChat(orgId: string, id: string) {
  write(orgId, readChats(orgId).filter(c => c.id !== id));
}

/** Newest first, under Today / Yesterday / Previous 7 Days / Older; empty groups are left out. */
export function groupChats<T>(chats: SavedChat<T>[], now = Date.now()) {
  const groups = ['Today', 'Yesterday', 'Previous 7 Days', 'Older'].map(label => ({ label, chats: [] as SavedChat<T>[] }));
  for (const c of [...chats].sort((a, b) => b.at - a.at)) {
    const days = differenceInCalendarDays(now, c.at);
    groups[days <= 0 ? 0 : days === 1 ? 1 : days <= 7 ? 2 : 3]!.chats.push(c);
  }
  return groups.filter(g => g.chats.length > 0);
}
