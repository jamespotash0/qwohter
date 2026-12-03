import { describe, expect, it } from 'vitest';
import { bidBlockers } from '@shared/bid/flags.ts';

const flag = { code: 'no_totals' as const, message: 'No totals stated.', lineIndexes: [] };
const bad = { name: 'Q-1.pdf', check_result: { ok: false, flags: [flag] } };

describe('bidBlockers', () => {
  it('lists an unaccepted document flag with its file name', () => {
    expect(bidBlockers([bad], [])).toEqual(['Q-1.pdf: No totals stated.']);
  });
  it('skips an accepted document', () => {
    const accepted = { ...bad, check_result: { ...bad.check_result, accepted_by: 'u1' } };
    expect(bidBlockers([accepted], [])).toEqual([]);
  });
  it('counts review and reprice lines', () => {
    const lines = [{ status: 'needs_review' as const }, { status: 'needs_review' as const }, { status: 'needs_reprice' as const }, { status: 'ok' as const }];
    expect(bidBlockers([], lines)).toEqual(['2 lines need review.', '1 lines need a new manufacturer price.']);
  });
  it('is empty when everything is ok', () => {
    expect(bidBlockers([{ name: 'a', check_result: { ok: true, flags: [] } }], [{ status: 'ok' }])).toEqual([]);
  });
});
