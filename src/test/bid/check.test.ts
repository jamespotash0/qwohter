import { describe, it, expect } from 'vitest';
import { checkExtraction } from '@shared/bid/check';
import type { Category, Extraction, LineDraft, StatedTotals } from '@shared/bid/types';

const line = (ext: number, o: Partial<LineDraft> & { category?: Category } = {}): LineDraft => ({
  manufacturer: null, partNumber: null, description: 'x', options: [], tag: null, quantity: 1, unit: null,
  listUnitCents: null, discountPct: null, netUnitCents: ext, netExtCents: ext, category: 'product',
  confidence: 1, source: {}, ...o,
});
const ex = (lines: LineDraft[], t: Partial<StatedTotals> = {}): Extraction => ({
  manufacturer: null, quoteNumber: null, quoteDate: null, projectName: null, lines,
  totals: { subtotalCents: null, freightCents: null, taxCents: null, totalCents: null, lineCount: null, ...t },
});
const codes = (e: Extraction) => checkExtraction(e).flags.map(f => f.code);

describe('checkExtraction', () => {
  it('passes an exact quote', () => {
    const e = ex([line(2800000), line(682000), line(577000), line(102200, { category: 'freight' })],
      { subtotalCents: 4059000, freightCents: 102200, totalCents: 4161200 });
    expect(checkExtraction(e)).toEqual({ ok: true, flags: [] });
  });

  it('flags spec example mismatch', () => {
    const r = checkExtraction(ex([line(4121200)], { subtotalCents: 4161200 }));
    expect(r.ok).toBe(false);
    expect(r.flags.find(f => f.code === 'subtotal_mismatch')?.message)
      .toBe("Line items add up to $41,212.00 but the quote's subtotal is $41,612.00.");
  });

  it('page subtotal read as a line doubles the sum', () => {
    const e = ex([line(100000), line(50000), line(150000, { description: 'Page subtotal' })], { subtotalCents: 150000 });
    expect(codes(e)).toContain('subtotal_mismatch');
  });

  it('tolerates 1 cent of unit rounding', () => {
    const mk = (ext: number) => ex([line(ext, { quantity: 2.5, netUnitCents: 1235 })], { subtotalCents: ext });
    expect(codes(mk(3087))).not.toContain('line_math');
    const bad = checkExtraction(mk(3090)).flags.find(f => f.code === 'line_math');
    expect(bad?.lineIndexes).toEqual([0]);
  });

  it('credits sum correctly', () => {
    const e = ex([line(500000), line(-25000, { category: 'other' })], { subtotalCents: 475000 });
    expect(checkExtraction(e)).toEqual({ ok: true, flags: [] });
  });

  it('no totals is flagged, not passed', () => {
    const r = checkExtraction(ex([line(100)]));
    expect(r.ok).toBe(false);
    expect(r.flags.map(f => f.code)).toEqual(['no_totals']);
  });

  it('flags no lines, freight, total and count mismatches', () => {
    expect(codes(ex([]))).toEqual(['no_lines']);
    const e = ex([line(100), line(50, { category: 'freight' })],
      { subtotalCents: 100, freightCents: 60, totalCents: 200, lineCount: 2 });
    expect(codes(e)).toEqual(['freight_mismatch', 'total_mismatch', 'line_count']);
  });

  it('low confidence alone keeps ok', () => {
    const r = checkExtraction(ex([line(100, { confidence: 0.5 })], { subtotalCents: 100 }));
    expect(r.ok).toBe(true);
    expect(r.flags).toHaveLength(1);
    expect(r.flags[0]).toMatchObject({ code: 'low_confidence', lineIndexes: [0] });
  });
});
