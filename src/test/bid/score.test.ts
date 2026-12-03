import { describe, expect, it } from 'vitest';
import { scoreCase } from '../../../scripts/bench/score';
import type { IngestResult } from '@shared/bid/ingest.ts';

const line = (cents: number) => ({ netExtCents: cents }) as never;
const res = (cents: number[], ok: boolean): IngestResult => ({
  name: 'q.pdf', kind: 'quote', parser: 'ai', error: null, usage: [],
  extraction: { lines: cents.map(line), totals: { totalCents: null } } as never,
  check: { ok, flags: ok ? [] : [{ code: 'subtotal_mismatch', message: '', lineIndexes: [] }] },
});
const exp = { files: { 'q.pdf': { kind: 'quote' as const, subtotalCents: 4161200, lineCount: 2 } } };

describe('scoreCase', () => {
  it('silent_mismatch when the check passes but the sum is wrong', () => {
    expect(scoreCase([res([4000000, 59000], true)], exp).verdict).toBe('silent_mismatch');
  });
  it('flagged when the check fails', () => {
    expect(scoreCase([res([4000000, 59000], false)], exp).verdict).toBe('flagged');
  });
  it('pass on a match', () => {
    expect(scoreCase([res([4000000, 161200], true)], exp).verdict).toBe('pass');
  });
  it('no_expected without expected', () => {
    expect(scoreCase([res([1], true)], null).verdict).toBe('no_expected');
  });
});
