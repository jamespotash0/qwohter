import { describe, expect, it } from 'vitest';
import { buildThread } from '@/components/features/bids/thread';
import type { BidMessage, WordingEntry } from '@/services/bidsService';

const message = (id: string, created_at: string, o: Partial<BidMessage> = {}) => ({ id, created_at, role: 'user', content: id, variation_id: 'A', ...o }) as BidMessage;
const wording = (id: string, created_at: string, o: Partial<WordingEntry> = {}): WordingEntry =>
  ({ id, created_at, prompt: id, reply: null, failed: false, changed: true, variationId: 'B', ...o });

describe('buildThread', () => {
  it('puts price messages and wording requests in one thread, each with its variation', () => {
    const items = buildThread([message('m1', '2026-12-07T10:00:00Z'), message('m2', '2026-12-07T10:02:00Z', { variation_id: null })], [wording('w1', '2026-12-07T10:01:00Z')]);
    expect(items.map(i => [i.kind, i.id, i.variationId])).toEqual([['message', 'm1', 'A'], ['wording', 'w1', 'B'], ['message', 'm2', null]]);
  });

  it('orders by the moment, however the time is written', () => {
    const items = buildThread([message('later', '2026-12-07T10:00:00.5+00:00')], [wording('first', '2026-12-07T10:00:00+00:00')]);
    expect(items.map(i => i.id)).toEqual(['first', 'later']);
  });

  it('does not call a request that is still running a no-op', () => {
    const at = Date.parse('2026-12-07T10:00:00Z');
    const result = (now: number) => (buildThread([], [wording('w', '2026-12-07T10:00:00Z', { changed: false })], now)[0] as { result: string }).result;
    expect(result(at + 30_000)).toBe('Working on the document…');
    expect(result(at + 200_000)).toBe('Nothing changed in the document.');
  });

  it('says what came of each wording request', () => {
    const result = (o: Partial<WordingEntry>) => {
      const [i] = buildThread([], [wording('w', '2026-12-07T10:00:00Z', o)], Date.parse('2026-12-07T11:00:00Z'));
      return i!.kind === 'wording' ? i!.result : '';
    };
    expect(result({})).toBe('Updated the document.');
    expect(result({ reply: 'Shortened the intro.' })).toBe('Shortened the intro.');
    expect(result({ changed: false })).toBe('Nothing changed in the document.');
    expect(result({ changed: false, failed: true })).toBe("I couldn't make that change. The document is as it was.");
  });
});
