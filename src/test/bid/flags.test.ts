import { describe, expect, it } from 'vitest';
import { bidBlockers } from '@shared/bid/flags.ts';

const flag = { code: 'no_totals' as const, message: 'No totals stated.', lineIndexes: [] };
const doc = (id: string, check_result: { ok: boolean; flags: typeof flag[]; accepted_by?: string } | null, o: Record<string, string> = {}) =>
  ({ id, name: `${id}.pdf`, status: 'parsed', kind: 'quote', check_result, ...o });
const line = (status: 'ok' | 'needs_review' | 'needs_reprice', source_document_id: string | null = 'Q-1') => ({ status, source_document_id });
const bad = doc('Q-1', { ok: false, flags: [flag] });

describe('bidBlockers', () => {
  it('lists an unaccepted document flag with its file name', () => {
    expect(bidBlockers([bad], [line('ok')])).toEqual(['Q-1.pdf: No totals stated.']);
  });
  it('skips an accepted document', () => {
    expect(bidBlockers([doc('Q-1', { ok: false, flags: [flag], accepted_by: 'u1' })], [line('ok')])).toEqual([]);
  });
  it('counts review and reprice lines', () => {
    const lines = [line('needs_review'), line('needs_review'), line('needs_reprice'), line('ok')];
    expect(bidBlockers([], lines)).toEqual(['2 lines need review.', '1 line needs a new manufacturer price.']);
  });
  it('blocks a failed file and a quote that gave no lines', () => {
    expect(bidBlockers([doc('Q-1', null, { status: 'failed' })], [])).toEqual(["Q-1.pdf: couldn't be read — re-upload or remove it."]);
  });
  it('is empty when everything is ok', () => {
    expect(bidBlockers([doc('Q-1', { ok: true, flags: [] })], [line('ok')])).toEqual([]);
  });
});
