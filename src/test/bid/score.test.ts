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
  it('silent_mismatch on kind mismatch with an ok check', () => {
    expect(scoreCase([{ ...res([4000000, 161200], true), kind: 'spec' }], exp).verdict).toBe('silent_mismatch');
  });
  it('silent_mismatch on a line count diff', () => {
    expect(scoreCase([res([4161200], true)], exp).verdict).toBe('silent_mismatch');
  });
  it('silent_mismatch on a stated total diff', () => {
    const e = { files: { 'q.pdf': { kind: 'quote' as const, totalCents: 5 } } };
    expect(scoreCase([res([1], true)], e).verdict).toBe('silent_mismatch');
  });
  it('flagged when the file errored', () => {
    const r = { ...res([], true), extraction: null, check: null, error: 'bad' };
    expect(scoreCase([r], { files: { 'q.pdf': { kind: 'quote' } } }).verdict).toBe('flagged');
  });
  it('flagged for a file not in expected', () => {
    const r = scoreCase([{ ...res([1], true), name: 'z.pdf' }, res([4000000, 161200], true)], exp);
    expect(r.verdict).toBe('flagged');
    expect(r.notes[0]).toContain('not in expected');
  });
  it('silent_mismatch when an expected file has no result', () => {
    const r = scoreCase([], exp);
    expect(r.verdict).toBe('silent_mismatch');
    expect(r.notes).toContain('q.pdf: expected but not read');
  });
  it('silent beats flagged across files, in either order', () => {
    const e = { files: { 'a.pdf': { kind: 'quote' as const, subtotalCents: 1 }, 'b.pdf': { kind: 'quote' as const, subtotalCents: 1 } } };
    const a = { ...res([2], false), name: 'a.pdf' };
    const b = { ...res([2], true), name: 'b.pdf' };
    expect(scoreCase([a, b], e).verdict).toBe('silent_mismatch');
    expect(scoreCase([b, a], e).verdict).toBe('silent_mismatch');
  });
});
