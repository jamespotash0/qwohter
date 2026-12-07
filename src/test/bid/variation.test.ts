import { describe, expect, it } from 'vitest';
import { changedVariations } from '@shared/bid/variation.ts';
import { price } from '@shared/bid/pricing.ts';
import type { PricingOp, SnapLine, Snapshot } from '@shared/bid/types.ts';

const line = (id: string, variationId: string, cents: number): SnapLine => ({
  id, variationId, manufacturer: null, partNumber: null, description: id, options: [], tag: null, productType: null, specSection: null,
  quantity: 1, unit: null, netUnitCents: cents, netExtCents: cents, category: 'product', status: 'ok',
});
const snap: Snapshot = {
  variations: [{ id: 'A', name: 'Kwik-Wall', sort: 0 }, { id: 'B', name: 'Modernfold', sort: 1 }],
  lines: [line('a1', 'A', 10000), line('b1', 'B', 20000)],
};
const markup = (pct: number, variationId?: string): PricingOp => ({ type: 'markup_pct', scope: { kind: 'all_product' }, pct, ...(variationId ? { variationId } : {}) });
const freight = (variationId?: string): PricingOp => ({ type: 'fixed_line', label: 'Permit', sellCents: 5000, ...(variationId ? { variationId } : {}) });

describe('changedVariations', () => {
  it('names only the variation whose rule changed', () => {
    expect(changedVariations(price(snap, [markup(30)]), price(snap, [markup(30, 'A'), markup(25, 'B')]))).toEqual(['B']);
  });

  it('ignores a rule split in two when no amount changed', () => {
    const before = price(snap, [markup(30), freight()]);
    const after = price(snap, [markup(30, 'A'), markup(30, 'B'), freight('A'), freight('B')]);
    expect(changedVariations(before, after)).toEqual([]);
  });

  it('sees money moved between lines when the total stays the same', () => {
    const before = price(snap, [markup(10)]);
    const after = price(snap, [{ type: 'fixed_line', label: 'Permit', sellCents: 1000, variationId: 'A' }, markup(10, 'B')]);
    expect(before.variations[0]!.sellCents).toBe(after.variations[0]!.sellCents);
    expect(changedVariations(before, after)).toEqual(['A']);
  });
});
