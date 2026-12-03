import { describe, expect, it } from 'vitest';
import { snapshotFrom } from '@shared/bid/snapshot.ts';

const row = (id: string, o: Record<string, unknown> = {}) => ({
  id, variation_id: 'A', manufacturer: 'Hufcor', part_number: null, description: id, options: [], tag: null,
  product_type: null, spec_section: null, quantity: 2, unit: 'ea', net_unit_cents: 500, net_ext_cents: 1000,
  category: 'product', status: 'ok', removed_at: null, created_at: '2026-12-01T00:00:00Z', ...o,
});

describe('snapshotFrom', () => {
  it('orders variations by sort and lines by created_at, dropping removed lines', () => {
    const s = snapshotFrom(
      [{ id: 'B', name: 'Alt', sort: 1 }, { id: 'A', name: 'Base', sort: 0 }],
      [
        row('late', { created_at: '2026-12-02T00:00:00Z' }),
        row('gone', { removed_at: '2026-12-02T00:00:00Z' }),
        row('early'),
      ],
    );
    expect(s.variations.map(v => v.id)).toEqual(['A', 'B']);
    expect(s.lines.map(l => l.id)).toEqual(['early', 'late']);
    expect(s.lines[0]).toEqual({
      id: 'early', variationId: 'A', manufacturer: 'Hufcor', partNumber: null, description: 'early', options: [], tag: null,
      productType: null, specSection: null, quantity: 2, unit: 'ea', netUnitCents: 500, netExtCents: 1000, category: 'product', status: 'ok',
    });
  });
  it('orders lines of one insert by line_no, then id; missing line_no last', () => {
    const s = snapshotFrom([{ id: 'A', name: 'Base', sort: 0 }],
      [row('c', { line_no: null }), row('b', { line_no: 2 }), row('z', { line_no: 1 }), row('a', { line_no: null })]);
    expect(s.lines.map(l => l.id)).toEqual(['z', 'b', 'a', 'c']);
  });
});
