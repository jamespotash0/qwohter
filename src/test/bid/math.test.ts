import { describe, expect, it } from 'vitest';
import { describeMath, diffVersions } from '@shared/bid/math.ts';
import { price } from '@shared/bid/pricing.ts';
import type { PricingOp, SnapLine, Snapshot } from '@shared/bid/types.ts';

const line = (id: string, cents: number, o: Partial<SnapLine> = {}): SnapLine => ({
  id, variationId: 'A', manufacturer: 'Hufcor', partNumber: null, description: id, options: [], tag: null,
  productType: null, specSection: null, quantity: 1, unit: null, netUnitCents: cents, netExtCents: cents,
  category: 'product', status: 'ok', ...o,
});
const spec = (extra: SnapLine[] = []): Snapshot => ({
  variations: [{ id: 'A', name: 'Base', sort: 0 }],
  lines: [line('p1', 2800000), line('p2', 682000), line('p3', 577000), line('f', 102200, { category: 'freight' }), ...extra],
});
const markup = (pct: number): PricingOp => ({ type: 'markup_pct', scope: { kind: 'all_product' }, pct });
const labor: PricingOp = { type: 'labor', crew: 5, ratePerDayCents: 20000, days: 3, markupPct: 20 };
const ops30 = [markup(30), labor];
const SPEC_LINES = [
  'Product: cost $40,590.00, sell $52,767.00',
  'Labor: cost $3,000.00, sell $3,600.00',
  'Freight: cost $1,022.00, sell $1,022.00',
  'Total $57,389.00 · Profit $12,777.00 (22.3% margin)',
];

describe('describeMath', () => {
  it('reads back the spec example', () => {
    expect(describeMath(spec(), ops30, price(spec(), ops30), null)).toBe(SPEC_LINES.join('\n'));
  });

  it('adds the change from the previous version', () => {
    const prev = { priced: price(spec(), ops30), number: 2 };
    const ops: PricingOp[] = [...ops30, { type: 'target_total', totalCents: 5426900, adjust: { kind: 'all_product' } }];
    const out = describeMath(spec(), ops, price(spec(), ops), prev).split('\n');
    expect(out.at(-1)).toBe('Change from v2: −$3,120.00, margin 22.3% → 17.8%');
  });

  it('shows vendor tax at cost and headers per variation', () => {
    const s: Snapshot = {
      variations: [{ id: 'A', name: 'Base', sort: 0 }, { id: 'B', name: 'Alt', sort: 1 }],
      lines: [line('p', 10000), line('t', 800, { category: 'tax' }), line('q', 5000, { variationId: 'B' })],
    };
    const out = describeMath(s, [markup(10)], price(s, [markup(10)]), null).split('\n');
    expect(out).toContain('Base');
    expect(out).toContain('Tax (from quote): cost $8.00, sell $8.00');
    expect(out).toContain('Alt');
  });
});

describe('diffVersions', () => {
  const v = (s: Snapshot, ops: PricingOp[]) => ({ snapshot: s, ops, priced: price(s, ops) });
  it('describes op, line and total changes', () => {
    const out = diffVersions(v(spec(), ops30), v(spec([line('p4', 1000)]), [markup(25), labor]));
    expect(out).toContain('Product markup 30% → 25%');
    expect(out).toContain('1 line added');
    expect(out.some(l => l.startsWith('Total −$'))).toBe(true);
    const cut = diffVersions(v(spec(), ops30), v(spec(), [...ops30, { type: 'target_total', totalCents: 5426900, adjust: { kind: 'all_product' } }]));
    expect(cut).toEqual(['Added: Total $54,269.00, adjusting Product', 'Total −$3,120.00', 'Margin 22.3% → 17.8%']);
    expect(out.some(l => l.startsWith('Margin 22.3% → '))).toBe(true);
    expect(out.some(l => l.includes('Labor'))).toBe(false);
  });
  it('lists added and removed ops', () => {
    const out = diffVersions(v(spec(), ops30), v(spec(), [markup(30), { type: 'freight', remove: true }]));
    expect(out).toContain('Added: Freight removed');
    expect(out).toContain('Removed: Labor 5 × $200.00/day × 3 days, +20%');
  });
});
