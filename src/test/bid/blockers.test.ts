import { describe, expect, it } from 'vitest';
import { documentBlockers } from '@shared/bid/blockers.ts';

const doc = (id: string, o: Record<string, string> = {}) => ({ id, name: `${id}.pdf`, status: 'parsed', kind: 'quote', ...o });

describe('documentBlockers', () => {
  it('blocks a failed document and a quote with no lines', () => {
    const docs = [doc('ok'), doc('failed', { status: 'failed', kind: 'other' }), doc('empty'), doc('drawing', { kind: 'drawing' })];
    expect(documentBlockers(docs, [{ source_document_id: 'ok' }])).toEqual([
      "failed.pdf: couldn't be read — re-upload or remove it.",
      "empty.pdf: couldn't be read — re-upload or remove it.",
    ]);
  });
  it('passes when every quote has lines', () => {
    expect(documentBlockers([doc('a')], [{ source_document_id: 'a' }, { source_document_id: null }])).toEqual([]);
  });
});
