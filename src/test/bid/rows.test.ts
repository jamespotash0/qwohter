import { describe, it, expect } from 'vitest';
import { toLineRows } from '@shared/bid/rows';
import type { Extraction, LineDraft } from '@shared/bid/types';

const line = (o: Partial<LineDraft> = {}): LineDraft => ({
  manufacturer: 'Acme', partNumber: 'P1', description: 'Panel', options: ['x'], tag: 'T1', quantity: 2, unit: 'ea',
  listUnitCents: 1000, discountPct: 10, netUnitCents: 900, netExtCents: 1800, category: 'product', confidence: 1, source: { row: 3 }, ...o,
});
const ex: Extraction = {
  manufacturer: 'Acme', quoteNumber: null, quoteDate: null, projectName: null, lines: [line(), line()],
  totals: { subtotalCents: null, freightCents: null, taxCents: null, totalCents: null, lineCount: null },
};
const ids = { orgId: 'o', bidId: 'b', variationId: 'v', documentId: 'd' };

describe('toLineRows', () => {
  it('marks low_confidence lines needs_review and copies cents unchanged', () => {
    const rows = toLineRows(ex, { ok: false, flags: [{ code: 'low_confidence', message: '', lineIndexes: [1] }] }, ids);
    expect(rows.map(r => r.status)).toEqual(['ok', 'needs_review']);
    expect(rows[0]).toMatchObject({ list_unit_cents: 1000, net_unit_cents: 900, net_ext_cents: 1800, source_ref: { row: 3 }, organization_id: 'o', proposal_id: 'b', variation_id: 'v', source_document_id: 'd' });
  });
  it('leaves lines ok when only no_totals is flagged', () => {
    const rows = toLineRows(ex, { ok: true, flags: [{ code: 'no_totals', message: '', lineIndexes: [0, 1] }] }, ids);
    expect(rows.map(r => r.status)).toEqual(['ok', 'ok']);
  });
  it('numbers lines in extraction order', () => {
    expect(toLineRows(ex, { ok: true, flags: [] }, ids).map(r => r.line_no)).toEqual([1, 2]);
  });
});
