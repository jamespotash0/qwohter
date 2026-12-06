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
const A = line('a', { netExtCents: 2_500_000, description: 'Door {{company.name}} <b>bold</b>', options: ['Hinge <i>x</i>', 'Closer'], tag: 'D-1' });
const B = line('b', { netExtCents: 1_559_000 }); // A + B cost $40,590.00
const F = line('f', { category: 'freight', description: 'Freight from Acme', netExtCents: 123_457, partNumber: null });
const vars = [{ id: 'v1', name: 'Base bid', sort: 0 }];
const clean = (lines: SnapLine[] = [A, B, F]): Snapshot => ({ variations: vars, lines });

const markup: PricingOp = { type: 'markup_pct', scope: { kind: 'all_product' }, pct: 30 };
const labor = (label?: string, o: object = {}): PricingOp => ({ type: 'labor', crew: 2, ratePerDayCents: 50_000, days: 2, ...(label ? { label } : {}), ...o }) as PricingOp;
const base = { proposal: { proposal_number: '15565', project_name: 'Library', job_location: '1 Elm St', due_date: '2026-12-20' }, client: { name: 'Pat', company: 'Example Builders' } };
const build = (snap: Snapshot, ops: PricingOp[], o: { variationId?: string; terms?: object; today?: string } = {}) => {
  const totals = price(snap, ops);
  const view = buildQuoteView({ ...base, version: { number: 1, snapshot: snap, totals, ops }, variationId: o.variationId ?? 'v1', terms: o.terms ?? {}, today: o.today ?? '2026-12-06', org: orgRow() });
  return { view, totals, snap };
};
const cents = (x: string) => Math.round(Number(x.replace(/[^\d.]/g, '')) * 100) * (x.startsWith('−') ? -1 : 1);
const names = (v: ReturnType<typeof build>['view']) => v.pricing.sectionOrder.map((k) => v.pricing.sections[k].name);

describe('buildQuoteView figures', () => {
  const { view, totals } = build(clean(), [markup, labor()]);

  it('prices items, sections and total as literals', () => {
    expect(view.items.a).toMatchObject({ price: '$32,500.00', quantity: '2', unit: 'EA', model: 'PN-a', manufacturer: 'Acme', tag: 'D-1' });
    expect(view.items.b).toMatchObject({ price: '$20,267.00', model: 'PN-b' });
    expect(view.pricing.sectionOrder).toEqual(['products', 'freight', 'labor-installation']);
    expect(view.pricing.sections).toEqual({
      products: { name: 'Base bid', total: '$52,767.00' },
      freight: { name: 'Freight', total: '$1,234.57' },
      'labor-installation': { name: 'Installation', total: '$2,000.00' },
    });
    expect(view.pricing).toMatchObject({ subtotal: '$56,001.57', tax: '', total: '$56,001.57' });
    expect(view.pricing.total).toBe(fmtCents(totals.variations[0].sellCents));
    expect(view.itemCount.words).toBe('TWO (2)');
  });

  it('shows tax apart from the subtotal', () => {
    const t = build(clean(), [markup, { type: 'tax', pct: 10 }]).view.pricing;
    expect(t).toMatchObject({ subtotal: '$54,001.57', tax: '$5,276.70' });
    expect(t.total).toBe('$59,278.27');
  });

  it('shows the second variation its own figures and number', () => {
    const snap: Snapshot = { variations: [...vars, { id: 'v2', name: 'Alternate', sort: 1 }], lines: [A, B, F, line('c', { variationId: 'v2', netExtCents: 100_000 })] };
    const v1 = build(snap, [markup]).view;
    const v2 = build(snap, [markup], { variationId: 'v2' }).view;
    expect([v1.proposal.number, v2.proposal.number]).toEqual(['15565.1', '15565.2']);
    expect(v2.itemOrder).toEqual(['c']);
    expect(v2.items.c.price).toBe('$1,300.00');
    expect(v2.pricing).toMatchObject({ subtotal: '$1,300.00', total: '$1,300.00' });
    expect(v2.pricing.sections).toEqual({ products: { name: 'Alternate', total: '$1,300.00' } });
    expect(v1.pricing.total).toBe('$54,001.57');
    expect(build(clean(), [markup]).view.proposal.number).toBe('15565');
  });

  it('numbers variations by sort, not array order', () => {
    const snap: Snapshot = { variations: [{ id: 'v2', name: 'Alternate', sort: 1 }, ...vars], lines: [A, line('c', { variationId: 'v2', netExtCents: 100_000 })] };
    expect(build(snap, []).view.proposal.number).toBe('15565.1');
    expect(build(snap, [], { variationId: 'v2' }).view.proposal.number).toBe('15565.2');
  });
});

describe('deposit and dates', () => {
  it('rounds the deposit in cents and the balance is the rest', () => {
    const { view } = build(clean(), [markup, labor()], { terms: { depositPct: 33.3, validityDays: 30, paymentTerms: 'Net 30' } });
    expect(view.terms).toEqual({ depositPct: '33.3', depositAmount: '$18,648.52', balanceAmount: '$37,353.05', validityDays: '30', paymentTerms: 'Net 30' });
  });

  it('rounds a half cent away from zero', () => {
    const { view } = build(clean([]), [{ type: 'fixed_line', label: 'Setup', sellCents: 1001 }], { terms: { depositPct: 50 } });
    expect(view.pricing.total).toBe('$10.01');
    expect(view.terms).toMatchObject({ depositAmount: '$5.01', balanceAmount: '$5.00' });
  });

  it('leaves deposit fields empty when no deposit is set', () => {
    expect(build(clean(), []).view.terms).toEqual({ depositPct: '', depositAmount: '', balanceAmount: '', validityDays: '', paymentTerms: '' });
    expect(build(clean(), []).view.proposal.validUntil).toBe('');
  });

  it('adds validity days to the calendar date, across month, year and DST', () => {
    const until = (today: string, validityDays: number) => build(clean(), [], { today, terms: { validityDays } }).view.proposal.validUntil;
    expect(until('2026-12-06', 45)).toBe('Jan 20, 2027');
    expect(until('2026-12-31', 1)).toBe('Jan 1, 2027');
    expect(until('2026-11-01', 1)).toBe('Nov 2, 2026');
    expect(until('2026-03-08', 1)).toBe('Mar 9, 2026');
    expect(build(clean(), [], { today: '2026-12-31' }).view.proposal.date).toBe('Dec 31, 2026');
  });

  it('refuses a bad today with a clear message', () => {
    expect(() => build(clean(), [], { today: 'Dec 6' })).toThrow(/YYYY-MM-DD/);
    expect(() => build(clean(), [], { today: '2026-13-45' })).toThrow(/YYYY-MM-DD/);
  });

  it('carries info under the legacy names', () => {
    expect(build(clean(), []).view.info).toMatchObject({ projectName: 'Library', jobLocation: '1 Elm St', clientName: 'Pat', clientCompany: 'Example Builders' });
  });
});

describe('sections and labels', () => {
  it('sums sections to the subtotal for every op type', () => {
    const all: PricingOp[] = [markup, labor(), { type: 'fixed_line', label: 'Permit fee', costCents: 5_000, sellCents: 77_777 },
      { type: 'per_unit_charge', scope: { kind: 'all_product' }, amountPerUnitCents: 1_111, label: 'Crating' },
      { type: 'override_line', lineId: 'b', sellCents: 2_033_333 }, { type: 'discount', scope: { kind: 'all_product' }, pct: 3 }, { type: 'tax', pct: 8.25 }];
    const extra: PricingOp[][] = [[], [{ type: 'target_total', totalCents: 6_000_001, adjust: { kind: 'all_product' } }],
      [{ type: 'round', scope: { kind: 'all_product' }, toCents: 10_000 }], [{ type: 'freight', remove: true }], [{ type: 'target_margin_pct', scope: { kind: 'all_product' }, pct: 20 }]];
    for (const more of extra) {
      const { view, totals } = build(clean(), [...all, ...more]);
      const sum = view.pricing.sectionOrder.reduce((a, k) => a + cents(view.pricing.sections[k].total), 0);
      const v = totals.variations[0];
      expect(sum).toBe(v.sellCents - v.taxCents);
      expect(cents(view.pricing.total)).toBe(v.sellCents);
    }
  });

  it('labels freight "Freight" and a plain discount "Discount", negative', () => {
    const { view } = build(clean(), [markup, { type: 'discount', scope: { kind: 'all_product' }, pct: 5 }]);
    expect(names(view)).toEqual(['Base bid', 'Freight', 'Discount']);
    expect(view.pricing.sections['discount-discount'].total).toBe('−$2,638.35');
    expect(names(build(clean(), [{ type: 'discount', scope: { kind: 'all_product' }, amountCents: 100, label: 'Volume discount' }]).view)).toContain('Volume discount');
  });

  it('never prints how labor was priced', () => {
    const labelOf = (l?: string, o: object = {}) => names(build(clean(), [labor(l, o)]).view).at(-1);
    expect(labelOf()).toBe('Installation');
    expect(labelOf('Demolition')).toBe('Demolition');
    for (const l of ['$900/day', '2 × 3 days', 'Crew of 2', 'Install at 25% markup', 'per day']) expect(labelOf(l)).toBe('Installation');
  });

  it('keys sections by kind and label, not op position, and keeps duplicates apart', () => {
    const fee: PricingOp = { type: 'fixed_line', label: 'Permit fee', sellCents: 5_000 };
    const one = build(clean(), [labor(), fee]).view.pricing;
    const two = build(clean(), [fee, labor()]).view.pricing;
    expect(one.sections['charge-permit_fee']).toEqual({ name: 'Permit fee', total: '$50.00' });
    expect(two.sections['charge-permit_fee']).toEqual(one.sections['charge-permit_fee']);
    expect(two.sections['labor-installation']).toEqual(one.sections['labor-installation']);
    const dup = build(clean(), [labor(), labor(undefined, { days: 1 })]).view.pricing;
    expect(dup.sectionOrder.slice(-2)).toEqual(['labor-installation', 'labor-installation-2']);
    expect(dup.sections['labor-installation-2'].total).toBe('$1,000.00');
  });

  it('hides zero freight', () => {
    expect(build(clean(), [{ type: 'freight', remove: true }]).view.pricing.sectionOrder).toEqual(['products']);
    expect(build(clean([A, B]), []).view.pricing.sectionOrder).toEqual(['products']);
  });

  it('has no product section and says "NO" for no product lines', () => {
    const { view } = build(clean([]), [{ type: 'fixed_line', label: 'Setup', sellCents: 1001 }]);
    expect(view.pricing.sectionOrder).toEqual(['charge-setup']);
    expect(view.itemCount.words).toBe('NO');
  });
});

describe('manufacturer charges stay hidden', () => {
  const tax = line('t', { category: 'tax', description: 'Sales tax 8.25%', netExtCents: 334_868 });
  const fee = line('g', { category: 'fee', description: 'Crating fee', netExtCents: 15_013 });
  const disc = line('d', { category: 'fee', description: 'Dealer discount 40% off list', netExtCents: -400_009 });

  it('folds them into the product section and blanks item prices', () => {
    const { view } = build(clean([A, B, F, tax, fee, disc]), [markup]);
    expect(names(view)).toEqual(['Base bid', 'Freight']);
    // products 5,276,700 + 334,868 + 15,013 - 400,009
    expect(view.pricing.sections.products.total).toBe('$52,265.72');
    expect(view.items.a.price).toBe('');
    expect(view.items.b.price).toBe('');
    expect(JSON.stringify(view)).not.toMatch(/Sales tax|Dealer discount|Crating/);
    expect(view.pricing.total).toBe('$53,500.29');
  });

  it('keeps the sum when only manufacturer charges exist', () => {
    const { view } = build(clean([fee]), []);
    expect(view.pricing.sections.products.total).toBe('$150.13');
    expect(view.pricing.total).toBe('$150.13');
  });
});

describe('secrecy', () => {
  // Every cost-side figure is unlike every sell-side one, so the scan can skip nothing.
  const lines = [
    line('a', { netUnitCents: 1_250_009, netExtCents: 2_500_018, description: 'Door' }),
    line('b', { netUnitCents: 779_501, netExtCents: 1_559_002 }),
    line('f', { category: 'freight', netUnitCents: 123_457, netExtCents: 123_457 }),
    line('t', { category: 'tax', description: 'Sales tax 8.25%', netUnitCents: 206_251, netExtCents: 206_251 }),
    line('g', { category: 'fee', description: 'Handling fee', netUnitCents: 15_013, netExtCents: 15_013 }),
    line('d', { category: 'fee', description: 'Dealer discount 40%', netUnitCents: -400_009, netExtCents: -400_009 }),
  ];
  const ops: PricingOp[] = [markup, { type: 'freight', costCents: 123_457, sellCents: 150_001 },
    labor('Crew of 2 at $900.01/day', { ratePerDayCents: 90_001, days: 3, markupPct: 25 }),
    { type: 'fixed_line', label: 'Permit fee', costCents: 5_003, sellCents: 77_777 },
    { type: 'per_unit_charge', scope: { kind: 'all_product' }, amountPerUnitCents: 1_111, costPerUnitCents: 333, label: 'Crating' },
    { type: 'discount', scope: { kind: 'all_product' }, pct: 3 }, { type: 'tax', pct: 8.25 }];
  const { view, totals } = build(clean(lines), ops, { terms: { depositPct: 25 } });
  const v = totals.variations[0];
  const secret = [...v.lines.map((l) => l.costCents), ...lines.flatMap((l) => [l.netExtCents, l.netUnitCents]), v.costCents, v.profitCents].filter((c) => c !== 0);

  it('covers every kind of manufacturer figure', () => {
    expect(secret.length).toBeGreaterThan(12);
    expect(v.lines.filter((l) => l.lineId && ['tax', 'fee'].includes(l.category)).length).toBe(3);
  });

  it('shows none of them in the view or the prompt', () => {
    const texts = [JSON.stringify(view), JSON.stringify(buildDraftMessages({ quote: true, view, locked: [], rulesMd: '', samples: [] }).messages)];
    for (const text of texts) {
      for (const c of secret) {
        expect(text).not.toContain(fmtCents(c));
        expect(text).not.toContain(fmtCents(Math.abs(c)));
        expect(text).not.toContain(String(Math.abs(c)));
      }
      expect(text).not.toMatch(/margin|profit|"cost|netUnit|netExt|listUnit|Sales tax|Handling fee|Dealer discount|900\.01/i);
    }
    expect(view.items.a.price).toBe('');
  });

  it('has no undefined or null field', () => {
    expect(JSON.stringify(view)).not.toContain('null');
    const walk = (o: unknown): void => { for (const x of Object.values(o as object)) { expect(x).not.toBeUndefined(); if (typeof x === 'object') walk(x); } };
    walk(view);
  });
});

describe('manufacturer text', () => {
  it('renders {{slot}} and HTML in a description or option as inert text', () => {
    const { view } = build(clean(), []);
    const html = render('<div data-block="x">{{items.a.name}} {{items.a.options}}</div>', view, {});
    expect(html).toContain('Door {{company.name}} &lt;b&gt;bold&lt;/b&gt;');
    expect(html).toContain('Hinge &lt;i&gt;x&lt;/i&gt;<br>Closer');
    expect(html).not.toContain('<b>bold');
    expect(html).not.toContain(orgRow().name);
  });
});
