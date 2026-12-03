import { describe, expect, it } from 'vitest';
import { opLabel, toOps, toRawOps, validateOps } from '@shared/bid/ops.ts';
import type { PricingOp, SnapLine, Snapshot } from '@shared/bid/types.ts';

const line = (id: string, o: Partial<SnapLine> = {}): SnapLine => ({
  id, variationId: 'A', manufacturer: 'Hufcor', partNumber: null, description: id, options: [], tag: null,
  productType: null, specSection: null, quantity: 1, unit: null, netUnitCents: 100, netExtCents: 100,
  category: 'product', status: 'ok', ...o,
});
const snap: Snapshot = { variations: [{ id: 'A', name: 'Base', sort: 0 }], lines: [line('p1'), line('p2')] };
const blank = {
  type: null, variationId: null, scope: null, pct: null, crew: null, ratePerDay: null, days: null, markupPct: null,
  label: null, cost: null, sell: null, amountPerUnit: null, costPerUnit: null, amount: null, remove: null,
  roundTo: null, total: null, adjust: null, lineId: null,
};
const labor: PricingOp = { type: 'labor', crew: 5, ratePerDayCents: 20000, days: 3, markupPct: 20 };

describe('toOps', () => {
  it('converts dollars to cents and drops nulls', () => {
    expect(toOps([{ ...blank, type: 'labor', crew: 5, ratePerDay: 200, days: 3, markupPct: 20 }])).toEqual({ ops: [labor] });
    expect(toOps([{ ...blank, type: 'markup_pct', pct: 30, scope: { kind: 'all_product', name: null, category: null, productType: null, section: null, lineIds: null } }]))
      .toEqual({ ops: [{ type: 'markup_pct', pct: 30, scope: { kind: 'all_product' } }] });
  });
  it('reports missing labor fields', () => {
    expect(toOps([{ ...blank, type: 'labor', crew: 5, ratePerDay: 200, days: null }]))
      .toEqual({ errors: ['Labor needs crew, rate per day and days.'] });
  });
});

describe('validateOps', () => {
  it('flags scopes that match nothing', () => {
    expect(validateOps([{ type: 'markup_pct', pct: 20, scope: { kind: 'manufacturer', name: 'Modernfold' } }], snap))
      .toEqual(['No lines match manufacturer "Modernfold".']);
  });
  it('flags bad margins, variations and lines', () => {
    expect(validateOps([
      { type: 'target_margin_pct', pct: 100, scope: { kind: 'all_product' } },
      { type: 'override_line', lineId: 'zz', sellCents: 1 },
      { type: 'fixed_line', label: 'x', sellCents: 1, variationId: 'Q' },
    ], snap)).toEqual(['Margin must be below 100%.', 'Unknown line zz.', 'Unknown variation Q.']);
    expect(validateOps([labor], snap)).toEqual([]);
  });
});

describe('opLabel', () => {
  it('writes short English', () => {
    expect(opLabel(labor, snap)).toBe('Labor 5 × $200.00/day × 3 days, +20%');
    expect(opLabel({ type: 'markup_pct', pct: 30, scope: { kind: 'all_product' } }, snap)).toBe('Product markup 30%');
    expect(opLabel({ type: 'markup_pct', pct: 25, scope: { kind: 'manufacturer', name: 'Hufcor' } }, snap)).toBe('Hufcor markup 25%');
    expect(opLabel({ type: 'freight', remove: true }, snap)).toBe('Freight removed');
  });
});

describe('validateOps ids and cost', () => {
  it('checks target total cost and per-variation ids', () => {
    const s2: Snapshot = {
      variations: [{ id: 'A', name: 'Base', sort: 0 }, { id: 'B', name: 'Alt', sort: 1 }],
      lines: [line('p1'), line('z', { variationId: 'B', netExtCents: 0 })],
    };
    expect(validateOps([{ type: 'target_total', totalCents: 1, adjust: { kind: 'lines', lineIds: ['z'] } }], s2))
      .toEqual(["Can't reach that total: the lines it adjusts have no cost."]);
    expect(validateOps([
      { type: 'override_line', lineId: 'z', sellCents: 1, variationId: 'A' },
      { type: 'markup_pct', pct: 5, scope: { kind: 'lines', lineIds: ['p1'] }, variationId: 'B' },
    ], s2)).toEqual(['Unknown line z.', 'Unknown line p1.']);
  });
});

describe('tax scope and raw ops', () => {
  it('rejects marking up vendor tax', () => {
    expect(validateOps([{ type: 'markup_pct', pct: 10, scope: { kind: 'category', category: 'tax' } }], snap))
      .toEqual(['Tax lines from the manufacturer pass through at cost; use the tax step to charge sales tax.']);
  });
  it('round-trips through dollars', () => {
    const ops: PricingOp[] = [labor, { type: 'round', scope: { kind: 'all_product' }, toCents: 10000 },
      { type: 'target_total', totalCents: 123456, adjust: { kind: 'lines', lineIds: ['p1'] }, variationId: 'A' }];
    expect(toRawOps(ops)[0]).toMatchObject({ ratePerDay: 200 });
    expect(toOps(toRawOps(ops))).toEqual({ ops });
  });
});
