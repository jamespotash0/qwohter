import { describe, expect, it } from 'vitest';
import { buildQuoteView } from '../../../supabase/functions/_shared/proposal-engine/quote-view.ts';
import { buildDraftMessages } from '../../../supabase/functions/_shared/proposal-engine/prompt.ts';
import { render } from '../../../supabase/functions/_shared/proposal-engine/slots.ts';
import { price } from '../../../supabase/functions/_shared/bid/pricing.ts';
import { fmtCents } from '../../../supabase/functions/_shared/bid/money.ts';
import type { PricingOp, SnapLine, Snapshot } from '../../../supabase/functions/_shared/bid/types.ts';
import { orgRow } from './fixtures/proposal';
import { rowsToDrafts } from '../../../supabase/functions/_shared/bid/sheet.ts';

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
const keyOf = (v: ReturnType<typeof build>['view'], name: string) => v.pricing.sectionOrder.find((k) => v.pricing.sections[k].name === name)!;
const names = (v: ReturnType<typeof build>['view']) => v.pricing.sectionOrder.map((k) => v.pricing.sections[k].name);

describe('buildQuoteView figures', () => {
  const { view, totals } = build(clean(), [markup, labor()]);

  it('prices items, sections and total as literals', () => {
    expect(view.items.a).toMatchObject({ price: '$32,500.00', quantity: '2', unit: 'EA', model: 'PN-a', manufacturer: 'Acme', tag: 'D-1' });
    expect(view.items.b).toMatchObject({ price: '$20,267.00', model: 'PN-b' });
    expect(view.pricing.sectionOrder.slice(0, 2)).toEqual(['products', 'freight']);
    expect(Object.values(view.pricing.sections)).toEqual([
      { name: 'Base bid', total: '$52,767.00' }, { name: 'Freight', total: '$1,234.57' }, { name: 'Installation', total: '$2,000.00' },
    ]);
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
    expect(view.terms).toMatchObject({ depositPct: '33.3', depositAmount: '$18,648.52', balanceAmount: '$37,353.05', validityDays: '30', paymentTerms: 'Net 30' });
  });

  it('rounds a half cent away from zero', () => {
    const { view } = build(clean([]), [{ type: 'fixed_line', label: 'Setup', sellCents: 1001 }], { terms: { depositPct: 50 } });
    expect(view.pricing.total).toBe('$10.01');
    expect(view.terms).toMatchObject({ depositAmount: '$5.01', balanceAmount: '$5.00' });
  });

  it('leaves deposit fields empty when no deposit is set', () => {
    expect(build(clean(), []).view.terms).toEqual({ depositPct: '', depositAmount: '', balanceAmount: '', validityDays: '', paymentTerms: '', summary: '' });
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
    expect(() => build(clean(), [], { today: '2026-02-31' })).toThrow(/YYYY-MM-DD/);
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
    expect(view.pricing.sections[keyOf(view, 'Discount')].total).toBe('−$2,638.35');
    expect(names(build(clean(), [{ type: 'discount', scope: { kind: 'all_product' }, amountCents: 100, label: 'Volume discount' }]).view)).toContain('Volume discount');
  });

  it('shows a dealer label only when it names the work', () => {
    const shownAs = (op: PricingOp) => names(build(clean(), [op]).view).at(-1);
    const L = (label?: string) => labor(label);
    const fixed = (label: string): PricingOp => ({ type: 'fixed_line', label, sellCents: 5_000 });
    const unit = (label: string): PricingOp => ({ type: 'per_unit_charge', scope: { kind: 'all_product' }, amountPerUnitCents: 100, label });
    const disc = (label: string): PricingOp => ({ type: 'discount', scope: { kind: 'all_product' }, amountCents: 100, label });
    const hidden = ['Labor plus markup', 'Installation at cost', 'Two installers, three days', 'Labor: 5 installers × 3 days at $200', 'Overhead and profit 15%',
      'Reduce margin to 20%', '$900/day', 'Crew of 2', 'Install at 25% markup', 'per day', 'Net of list', 'Three men for 2 days', 'Cost-plus work', '8 hrs', 'Wholesale less 10', 'Dealer mark up', 'Install fifty percent over', 'Install: $45 an hour', 'Installation 3d', 'Installation 15 pct'];
    for (const l of hidden) {
      expect([shownAs(L(l)), shownAs(fixed(l)), shownAs(unit(l)), shownAs(disc(l))]).toEqual(['Installation', 'Additional work', 'Additional charge', 'Discount']);
    }
    for (const l of ['Demolition and removal', 'Union installation', 'Network cabling', 'Permits / fees', 'Courtesy discount', 'Phase 2 tear-out', 'Rated door hardware']) {
      expect([shownAs(L(l)), shownAs(fixed(l)), shownAs(unit(l)), shownAs(disc(l))]).toEqual([l, l, l, l]);
    }
    expect(shownAs(L())).toBe('Installation');
  });

  it('keys sections by kind and label, not op position', () => {
    const fee: PricingOp = { type: 'fixed_line', label: 'Permit fee', sellCents: 5_000 };
    const one = build(clean(), [labor(), fee]).view.pricing;
    const two = build(clean(), [fee, labor()]).view.pricing;
    for (const k of one.sectionOrder) expect(two.sections[k]).toEqual(one.sections[k]);
    expect(one.sectionOrder.length).toBe(4);
  });

  it('keeps labels that sanitize alike apart, whatever the order', () => {
    const a: PricingOp = { type: 'fixed_line', label: 'Permits & fees', sellCents: 1_000 };
    const b: PricingOp = { type: 'fixed_line', label: 'Permits / fees', sellCents: 2_000 };
    for (const ops of [[a, b], [b, a]]) {
      const p = build(clean(), ops).view.pricing;
      expect(p.sections[keyOf(build(clean(), ops).view, 'Permits & fees')].total).toBe('$10.00');
      expect(p.sections[keyOf(build(clean(), ops).view, 'Permits / fees')].total).toBe('$20.00');
    }
  });

  it('merges identical labels into one section', () => {
    const { view } = build(clean(), [labor(), labor(undefined, { days: 1 })]);
    expect(names(view).filter((n) => n === 'Installation')).toHaveLength(1);
    expect(view.pricing.sections[keyOf(view, 'Installation')].total).toBe('$3,000.00');
    expect(view.pricing.subtotal).toBe(fmtCents(cents(view.pricing.total)));
  });

  it('hides zero freight', () => {
    expect(build(clean(), [{ type: 'freight', remove: true }]).view.pricing.sectionOrder).toEqual(['products']);
    expect(build(clean([A, B]), []).view.pricing.sectionOrder).toEqual(['products']);
  });

  it('has no product section and no count for no product lines', () => {
    const { view } = build(clean([]), [{ type: 'fixed_line', label: 'Setup', sellCents: 1001 }]);
    expect(names(view)).toEqual(['Additional work'.replace('Additional work', 'Setup')]);
    expect(view.pricing.sectionOrder).toHaveLength(1);
    expect(view.pricing.sections.products).toBeUndefined();
    expect(view.itemCount.words).toBe('');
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

  it('treats saved product lines that are really charges as charges', () => {
    const rows = [
      line('x', { description: 'Dealer discount 40% off list', netExtCents: -3_517_800, partNumber: null }),
      line('y', { description: 'Sales tax 8.25%', netExtCents: 435_328, partNumber: null }),
      line('z', { description: 'Shipping & handling', netExtCents: 50_000, partNumber: null }),
    ];
    const { view } = build(clean([A, B, ...rows]), [markup]);
    expect(names(view)).toEqual(['Base bid', 'Freight']);
    expect(view.itemOrder).toEqual(['a', 'b']);
    expect(view.items.a.price).toBe('');
    expect(view.pricing.sections.freight.total).toBe('$650.00'); // saved sell: the 30% markup had already reached it
    expect(JSON.stringify(view)).not.toMatch(/Dealer discount|Sales tax|Shipping/);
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

describe('discounts and deducts on an imported quote', () => {
  // Import rows -> lines -> price() -> view, as a real upload goes.
  const upload = (rows: string[][], ops: PricingOp[]) => {
    const drafts = rowsToDrafts(rows, { model_number: 0, description: 1, quantity: 2, unit_cost: 3 });
    const snap: Snapshot = { variations: vars, lines: drafts.map((d, i) => line(`r${i}`, { partNumber: d.partNumber, description: d.description, quantity: d.quantity, netUnitCents: d.netUnitCents, netExtCents: d.netExtCents, category: d.category })) };
    return { ...build(snap, ops), cats: drafts.map((d) => d.category) };
  };
  const wall = [['W100', 'Wall system', '1', '67650.00'], ['', 'Dealer discount 40% off list', '1', '-27060.00'], ['', 'Freight', '1', '1500.00']];
  const doors = [['D102', 'Door 102', '1', '5000.00'], ['D103', 'Door 103', '1', '5000.00'], ['', 'Deduct: omit Door 103', '1', '-5000.00']];
  const margin: PricingOp = { type: 'target_margin_pct', scope: { kind: 'all_product' }, pct: 20 };

  it('marks up what is left after a dealer discount', () => {
    const { view, cats } = upload(wall, [markup]);
    expect(cats).toEqual(['product', 'product', 'freight']);
    expect(view.pricing.total).toBe('$54,267.00'); // (67,650 - 27,060) x 1.3 + 1,500
    expect(view.pricing.sections.products.total).toBe('$52,767.00');
    expect(view.items.r0.price).toBe('');
    expect(JSON.stringify(view)).not.toMatch(/Dealer discount/);
  });

  it('marks up what is left after a deduct', () => {
    const { view } = upload(doors, [markup]);
    expect(view.pricing.total).toBe('$6,500.00');
    expect(view.itemOrder).toEqual(['r0', 'r1']);
    expect(JSON.stringify(view)).not.toMatch(/Deduct/);
  });

  it('takes the same credits into a target margin', () => {
    expect(upload(wall, [margin]).view.pricing.total).toBe('$52,237.50');
    expect(upload(doors, [margin]).view.pricing.total).toBe('$6,250.00');
  });

  it('keeps labels that differ only by punctuation apart', () => {
    const a: PricingOp = { type: 'fixed_line', label: `Lift 10'`, sellCents: 1_000 };
    const b: PricingOp = { type: 'fixed_line', label: 'Lift 10"', sellCents: 2_000 };
    const { view } = build(clean(), [a, b]);
    expect(view.pricing.sections[keyOf(view, `Lift 10'`)].total).toBe('$10.00');
    expect(view.pricing.sections[keyOf(view, 'Lift 10"')].total).toBe('$20.00');
  });
});

describe('buildQuoteView header', () => {
  it("carries the dealer's contact and the client's address, empty when unknown", () => {
    const snap = clean();
    const totals = price(snap, [markup]);
    const input = { ...base, version: { number: 1, snapshot: snap, totals, ops: [markup] }, variationId: 'v1', terms: {}, today: '2026-12-06', org: orgRow() };
    const view = buildQuoteView({ ...input, client: { ...base.client, address: '469 7th Ave, New York, NY' }, contact: { name: 'Stan Potash', email: 'stan@example.com' } });
    expect([view.company.contactName, view.company.contactEmail, view.info.clientAddress]).toEqual(['Stan Potash', 'stan@example.com', '469 7th Ave, New York, NY']);
    const bare = buildQuoteView(input);
    expect([bare.company.contactName, bare.company.contactEmail, bare.info.clientAddress]).toEqual(['', '', '']);
  });
});
