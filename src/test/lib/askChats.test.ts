import { describe, expect, it } from 'vitest';
import { groupChats } from '@/lib/askChats';

describe('groupChats', () => {
  it('groups by calendar day, newest first, without empty groups', () => {
    const now = new Date(2026, 11, 6, 9).getTime();
    const chat = (id: string, ...d: [number, number, number, number]) => ({ id, title: id, at: new Date(...d).getTime(), turns: [] });
    const groups = groupChats([
      chat('old', 2026, 10, 1, 9),
      chat('early', 2026, 11, 6, 1),
      chat('late last night', 2026, 11, 5, 23), // under a day ago, but yesterday
      chat('latest', 2026, 11, 6, 8),
    ], now);
    expect(groups.map(g => [g.label, g.chats.map(c => c.id)])).toEqual([
      ['Today', ['latest', 'early']],
      ['Yesterday', ['late last night']],
      ['Older', ['old']],
    ]);
  });
});
