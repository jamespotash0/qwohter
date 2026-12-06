/** Past dashboard chats, per org and browser. */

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
