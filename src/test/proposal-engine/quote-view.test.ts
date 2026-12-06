import { describe, expect, it } from 'vitest';
import { buildQuoteView } from '../../../supabase/functions/_shared/proposal-engine/quote-view.ts';
import { buildDraftMessages } from '../../../supabase/functions/_shared/proposal-engine/prompt.ts';
import { render } from '../../../supabase/functions/_shared/proposal-engine/slots.ts';
import { price } from '../../../supabase/functions/_shared/bid/pricing.ts';
import { fmtCents } from '../../../supabase/functions/_shared/bid/money.ts';
import type { PricingOp, SnapLine, Snapshot } from '../../../supabase/functions/_shared/bid/types.ts';
import { orgRow } from './fixtures/proposal';

const line = (id: string, over: Partial<SnapLine>): SnapLine => ({
  id, variationId: 'v1', manufacturer: 'Acme', partNumber: `PN-${id}`, description: `Item ${id}`, options: [], tag: null,
  productType: null, specSection: null, quantity: 2, unit: 'EA', netUnitCents: 0, netExtCents: 0, category: 'product', status: 'ok', ...over,
});
const snapshot = (twoVariations = false): Snapshot => ({
  variations: [{ id: 'v1', name: 'Base bid', sort: 0 }, ...(twoVariations ? [{ id: 'v2', name: 'Alternate', sort: 1 }] : [])],
  lines: [
    line('a', { netExtCents: 2_500_000, description: 'Door {{company.name}} <b>bold</b>', options: ['Hinge <i>x</i>', 'Closer'], tag: 'D-1' }),
    line('b', { netExtCents: 1_559_000 }), // product total 4,059,000 = $40,590.00
    line('f', { category: 'freight', description: 'Freight from Acme', netExtCents: 123_457, partNumber: null }),
    ...(twoVariations ? [line('c', { variationId: 'v2', netExtCents: 100_000 })] : []),
  ],
});
const allOps: PricingOp[] = [
  { type: 'markup_pct', scope: { kind: 'all_product' }, pct: 30 },
  { type: 'labor', crew: 2, ratePerDayCents: 90_001, days: 3, markupPct: 25 },
  { type: 'fixed_line', label: 'Permit fee', costCents: 5_000, sellCents: 77_777 },
  { type: 'per_unit_charge', scope: { kind: 'all_product' }, amountPerUnitCents: 1_111, costPerUnitCents: 333, label: 'Crating' },
  { type: 'override_line', lineId: 'b', sellCents: 2_033_333 },
  { type: 'discount', scope: { kind: 'all_product' }, pct: 3 },
  { type: 'tax', pct: 8.25 },
];
const base = { proposal: { proposal_number: '15565', project_name: 'Library', job_location: '1 Elm St', due_date: '2026-12-20' }, client: { name: 'Pat', company: 'Example Builders' } };
const build = (ops: PricingOp[], o: { two?: boolean; variationId?: string; terms?: object } = {}) => {
  const snap = snapshot(o.two);
  const totals = price(snap, ops);
  const view = buildQuoteView({ ...base, version: { number: 1, snapshot: snap, totals }, variationId: o.variationId ?? 'v1', terms: o.terms ?? {}, today: '2026-12-06', org: orgRow() });
  return { view, totals, snap };
};

describe('buildQuoteView', () => {
  it('matches the pricing engine and one literal total', () => {
    const { view, totals } = build([{ type: 'markup_pct', scope: { kind: 'all_product' }, pct: 30 }, { type: 'labor', crew: 2, ratePerDayCents: 50_000, days: 2 }]);
    const v = totals.variations[0];
    expect(view.pricing.total).toBe(fmtCents(v.sellCents));
    expect(view.pricing.subtotal).toBe(fmtCents(v.sellCents));
    expect(view.pricing.sections.products).toEqual({ name: 'Base bid', total: '$52,767.00' });
    expect(view.pricing.sections['op-1'].total).toBe('$2,000.00');
    // 4,059,000 * 1.3 = 5,276,700, plus freight 123,457 (no markup), plus labor 200,000
    expect(view.pricing.total).toBe('$56,001.57');
  });

  it('keeps manufacturer freight out of items and in a section', () => {
    const { view } = build([]);
    expect(view.itemOrder).toEqual(['a', 'b']);
    expect(Object.values(view.pricing.sections).map((x) => x.name)).toEqual(['Base bid', 'Freight from Acme']);
  });

  it('sections add up to the subtotal and total adds tax, for every op type', () => {
    const { view, totals } = build(allOps);
    const cents = (x: string) => Math.round(Number(x.replace(/[^\d.−-]/g, '').replace('−', '-')) * 100);
    const sum = view.pricing.sectionOrder.reduce((a, k) => a + cents(view.pricing.sections[k].total), 0);
    expect(sum).toBe(cents(view.pricing.subtotal));
    expect(cents(view.pricing.subtotal) + cents(view.pricing.tax)).toBe(cents(view.pricing.total));
    expect(cents(view.pricing.total)).toBe(totals.variations[0].sellCents);
    expect(view.pricing.sectionOrder.map((k) => view.pricing.sections[k].name)).toContain('Discount 3%');
    expect(view.pricing.sections[view.pricing.sectionOrder.at(-1)!].total.startsWith('−$')).toBe(true);
  });

  it('works for target total, round and removed freight too', () => {
    for (const op of [
      { type: 'target_total', totalCents: 6_000_001, adjust: { kind: 'all_product' } },
      { type: 'round', scope: { kind: 'all_product' }, toCents: 10_000 },
      { type: 'freight', remove: true },
    ] as PricingOp[]) {
      const { view, totals } = build([{ type: 'markup_pct', scope: { kind: 'all_product' }, pct: 17 }, op, { type: 'tax', pct: 7 }]);
      const cents = (x: string) => Math.round(Number(x.replace(/[^\d.]/g, '')) * 100);
      const sum = view.pricing.sectionOrder.reduce((a, k) => a + cents(view.pricing.sections[k].total), 0);
      expect(sum).toBe(totals.variations[0].sellCents - totals.variations[0].taxCents);
    }
  });

  it('numbers variations .1 and .2 only when there are two', () => {
    expect(build([], { two: true }).view.proposal.number).toBe('15565.1');
    expect(build([], { two: true, variationId: 'v2' }).view.proposal.number).toBe('15565.2');
    expect(build([]).view.proposal.number).toBe('15565');
  });

  it('splits deposit and balance to the cent on an odd total', () => {
    const { view } = build([{ type: 'fixed_line', label: 'Odd', sellCents: 3 }, { type: 'tax', pct: 0 }], { terms: { depositPct: 33.3, validityDays: 30, paymentTerms: 'Net 30' } });
    const c = (x: string) => Math.round(Number(x.replace(/[^\d.]/g, '')) * 100);
    expect(c(view.terms.depositAmount) + c(view.terms.balanceAmount)).toBe(c(view.pricing.total));
    expect(view.terms).toMatchObject({ depositPct: '33.3', validityDays: '30', paymentTerms: 'Net 30' });
    expect(view.proposal.validUntil).toBe('Jan 5, 2027');
    expect(build([], { terms: {} }).view.terms.depositAmount).toBe('');
  });

  it('carries info under the legacy names', () => {
    const { view } = build([]);
    expect(view.info).toMatchObject({ projectName: 'Library', jobLocation: '1 Elm St', clientName: 'Pat', clientCompany: 'Example Builders' });
  });

  it('never shows cost, profit, margin, net or list figures, to readers or the model', () => {
    const { view, totals, snap } = build(allOps, { terms: { depositPct: 25 } });
    const v = totals.variations[0];
    const sells = new Set(v.lines.map((l) => l.sellCents));
    const secret = [...v.lines.map((l) => l.costCents), ...snap.lines.flatMap((l) => [l.netExtCents, l.netUnitCents]), v.costCents, v.profitCents]
      .filter((c) => c !== 0 && !sells.has(c) && c !== v.sellCents && c !== v.taxCents);
    expect(secret.length).toBeGreaterThan(5);
    const texts = [JSON.stringify(view), JSON.stringify(buildDraftMessages({ view, locked: [], rulesMd: '', samples: [] }).messages)];
    for (const text of texts) {
      for (const c of secret) {
        expect(text).not.toContain(fmtCents(c));
        expect(text).not.toContain(String(c));
      }
      expect(text).not.toMatch(/margin|profit|"cost|netUnit|netExt|listUnit/i);
    }
  });

  it('has no undefined field', () => {
    const { view } = build(allOps);
    expect(JSON.stringify(view)).not.toContain('null');
    const walk = (o: unknown): void => { for (const x of Object.values(o as object)) { expect(x).not.toBeUndefined(); if (typeof x === 'object') walk(x); } };
    walk(view);
    expect(Object.keys(view.items.a)).toContain('options');
  });

  it('renders a manufacturer\'s {{slot}} and HTML as inert text', () => {
    const { view } = build([]);
    const html = render('<div data-block="x">{{items.a.name}} {{items.a.options}}</div>', view, {});
    expect(html).toContain('Door {{company.name}} &lt;b&gt;bold&lt;/b&gt;');
    expect(html).toContain('Hinge &lt;i&gt;x&lt;/i&gt;<br>Closer');
    expect(html).not.toContain('<b>bold');
    expect(html).not.toContain(orgRow().name);
  });
});
