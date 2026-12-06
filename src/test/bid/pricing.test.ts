import { describe, expect, it } from 'vitest';
import { price, samePriced } from '@shared/bid/pricing.ts';
import { pct1 } from '@shared/bid/money.ts';
import type { PricingOp, SnapLine, Snapshot } from '@shared/bid/types.ts';

const line = (id: string, cents: number, o: Partial<SnapLine> = {}): SnapLine => ({
  id, variationId: 'A', manufacturer: 'Hufcor', partNumber: null, description: id, options: [], tag: null,
  productType: null, specSection: null, quantity: 1, unit: null, netUnitCents: cents, netExtCents: cents,
  category: 'product', status: 'ok', ...o,
});
const snap = (lines: SnapLine[]): Snapshot => ({
  variations: [{ id: 'A', name: 'Base', sort: 0 }, { id: 'B', name: 'Alt', sort: 1 }], lines,
});
// Spec example: product 4059000 across three lines, freight 102200.
const spec = () => snap([
  line('p1', 2800000), line('p2', 682000, { manufacturer: 'Modernfold' }), line('p3', 577000),
  line('f', 102200, { category: 'freight', manufacturer: null }),
]);
const all = { kind: 'all_product' } as const;
const markup = (pct: number, o: Partial<PricingOp> = {}): PricingOp => ({ type: 'markup_pct', scope: all, pct, ...o } as PricingOp);
const v = (s: Snapshot, ops: PricingOp[], id = 'A') => price(s, ops).variations.find(x => x.variationId === id)!;
const sell = (s: Snapshot, ops: PricingOp[], key: string) => v(s, ops).lines.find(l => l.key === key)?.sellCents;

describe('price', () => {
  it('prices the spec example', () => {
    const r = v(spec(), [markup(30), { type: 'labor', crew: 5, ratePerDayCents: 20000, days: 3, markupPct: 20 }]);
    expect(r.lines.filter(l => l.category === 'product').reduce((a, l) => a + l.sellCents, 0)).toBe(5276700);
    const labor = r.lines.find(l => l.category === 'labor')!;
    expect([labor.costCents, labor.sellCents, labor.label]).toEqual([300000, 360000, 'Installation']);
    expect(r.lines.find(l => l.category === 'freight')).toMatchObject({ costCents: 102200, sellCents: 102200 });
    expect(r.sellCents).toBe(5738900);
    expect(r.profitCents).toBe(1277700);
    expect(pct1(r.margin)).toBe('22.3%');
  });

  it('markup vs margin', () => {
    const s = snap([line('p', 1000000)]);
    expect(sell(s, [markup(30)], 'p')).toBe(1300000);
    expect(sell(s, [{ type: 'target_margin_pct', scope: all, pct: 30 }], 'p')).toBe(1428571);
  });

  it('last op wins', () => {
    expect(sell(snap([line('p', 1000000)]), [markup(30), markup(25)], 'p')).toBe(1250000);
  });

  it('scoped markups follow op order', () => {
    const huf = markup(25, { scope: { kind: 'manufacturer', name: 'Hufcor' } } as Partial<PricingOp>);
    // all_product then Hufcor: Hufcor lines 25, Modernfold 30.
    expect([sell(spec(), [markup(30), huf], 'p1'), sell(spec(), [markup(30), huf], 'p2')]).toEqual([3500000, 886600]);
    // Hufcor then all_product: all_product overwrites, everything 30.
    expect([sell(spec(), [huf, markup(30)], 'p1'), sell(spec(), [huf, markup(30)], 'p2')]).toEqual([3640000, 886600]);
  });

  it('freight remove and set', () => {
    // Removing freight from the bid doesn't make the carrier free: cost stays, sell is 0.
    const removed = v(spec(), [markup(30), { type: 'freight', remove: true }]);
    expect(removed.lines.find(l => l.category === 'freight')).toMatchObject({ costCents: 102200, sellCents: 0 });
    expect(removed.profitCents).toBe(5276700 - 4059000 - 102200);
    expect(removed.margin).toBeCloseTo((5276700 - 4059000 - 102200) / 5276700);
    expect(sell(spec(), [{ type: 'freight', sellCents: 150000 }], 'f')).toBe(150000);
    const added = v(snap([line('p', 100)]), [{ type: 'freight', sellCents: 150000 }]).lines.find(l => l.category === 'freight');
    expect(added?.sellCents).toBe(150000);
  });

  it('per unit charge sums scope quantity', () => {
    const s = snap([line('a', 100, { quantity: 8 }), line('b', 100, { quantity: 6 })]);
    const r = v(s, [{ type: 'per_unit_charge', scope: all, amountPerUnitCents: 15000, label: 'Install' }]);
    expect(r.lines.find(l => l.label === 'Install')?.sellCents).toBe(210000);
  });

  it('a credit row is not a unit, but a returned one is taken off the count', () => {
    const door = (id: string, quantity: number, netExtCents: number) => ({ ...spec().lines[0], id, quantity, netUnitCents: netExtCents / quantity, netExtCents, category: 'product' as const });
    const charge = (lines: ReturnType<typeof door>[]) => v({ ...spec(), lines }, [{ type: 'per_unit_charge', scope: all, amountPerUnitCents: 5000, label: 'Hardware' }])
      .lines.find(l => l.label === 'Hardware')?.sellCents;
    expect(charge([door('a', 10, 1000000)])).toBe(50000);
    expect(charge([door('a', 10, 1000000), door('discount', 1, -100000)])).toBe(50000);
    expect(charge([door('a', 10, 1000000), door('return', -1, -100000)])).toBe(45000);
  });

  it('discount adds a negative fee line', () => {
    const r = v(spec(), [markup(30), { type: 'discount', scope: all, pct: 5 }]);
    expect(r.lines.find(l => l.category === 'fee')).toMatchObject({ sellCents: -263835, costCents: 0 });
  });

  it('rounds scope lines', () => {
    const s = snap([line('p', 4059000)]);
    expect(sell(s, [markup(30), { type: 'round', scope: all, toCents: 10000 }], 'p')).toBe(5280000);
  });

  it('target total lands exactly', () => {
    const r = v(spec(), [markup(30), { type: 'target_total', totalCents: 6000000, adjust: all }]);
    expect(r.sellCents).toBe(6000000);
    expect(r.lines.find(l => l.key === 'f')?.sellCents).toBe(102200);
  });

  it('tax is its own line and leaves profit alone', () => {
    const before = v(spec(), [markup(30)]);
    const r = v(spec(), [markup(30), { type: 'tax', pct: 8.25 }]);
    expect(r.taxCents).toBe(435328);
    // The customer's total: tax is one of the priced lines, so adding taxCents again would charge it twice.
    expect(r.sellCents).toBe(r.lines.reduce((n, l) => n + l.sellCents, 0));
    expect(r.sellCents - r.taxCents).toBe(r.lines.filter(l => l.category !== 'tax').reduce((n, l) => n + l.sellCents, 0));
    expect(r.lines.find(l => l.category === 'tax')?.sellCents).toBe(435328);
    expect(r.sellCents).toBe(before.sellCents + 435328);
    expect(r.profitCents).toBe(before.profitCents);
    expect(r.margin).toBe(before.margin);
  });

  it('marks up credits symmetrically', () => {
    const r = v(snap([line('p', 1000000), line('c', -25000)]), [markup(30)]);
    expect(r.lines.find(l => l.key === 'c')?.sellCents).toBe(-32500);
    expect([r.costCents, r.sellCents, r.profitCents]).toEqual([975000, 1267500, 292500]);
  });

  it('variation ops stay in their variation', () => {
    const s = snap([line('a', 1000000), line('b', 1000000, { variationId: 'B' })]);
    const ops = [markup(30, { variationId: 'A' })];
    expect(v(s, ops, 'A').sellCents).toBe(1300000);
    expect(v(s, ops, 'B').sellCents).toBe(1000000);
  });

  it('passes vendor tax through at cost, outside taxCents', () => {
    const withTax = () => snap([...spec().lines, line('vt', 50000, { category: 'tax', manufacturer: null })]);
    const r = v(withTax(), [markup(30), { type: 'labor', crew: 5, ratePerDayCents: 20000, days: 3, markupPct: 20 }]);
    expect([r.sellCents, r.taxCents, r.profitCents]).toEqual([5788900, 0, 1277700]);
    expect(v(withTax(), [markup(30), { type: 'target_total', totalCents: 6000000, adjust: all }]).sellCents).toBe(6000000);
  });

  it('keeps labor in whole cents', () => {
    const r = v(snap([]), [{ type: 'labor', crew: 3, ratePerDayCents: 33333, days: 1.5, markupPct: 20 }]);
    expect(r.lines[0]).toMatchObject({ costCents: 149999, sellCents: 179999 });
  });

  it('rounds half away from zero on credits', () => {
    expect(sell(snap([line('c', -12345)]), [markup(30)], 'c')).toBe(-16049);
  });
});

describe('samePriced', () => {
  it('matches a stored copy with reordered keys and catches a changed cost', () => {
    const ops = [markup(30)];
    const a = price(spec(), ops);
    // jsonb hands keys back in its own order.
    const stored = JSON.parse(JSON.stringify(a), (_k, val) =>
      val && typeof val === 'object' && !Array.isArray(val) ? Object.fromEntries(Object.entries(val).reverse()) : val);
    expect(samePriced(a, stored)).toBe(true);
    const s = spec();
    s.lines[0]!.netExtCents += 100;
    expect(samePriced(price(s, ops), stored)).toBe(false);
    expect(samePriced(a, { variations: [] })).toBe(false);
  });
});
