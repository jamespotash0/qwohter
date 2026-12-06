// Deterministic pricing: fixed phases over a snapshot; within a phase, op order decides.
import type { Category, PricedLine, PricedVariation, Priced, PricingOp, Scope, SnapLine, Snapshot } from './types.ts';
import { roundHalfAway as rha } from './money.ts';

type Line = PricedLine & { snap?: SnapLine };
type Indexed = { op: PricingOp; i: number };
type OpOf<T extends PricingOp['type']> = Extract<PricingOp, { type: T }>;

const roundHalfAway = (n: number) => rha(n) || 0; // no -0 cents
// Integer-first so 8.25% of 5276700 is exact; half away from zero keeps credits symmetric.
export const pctOf = (cents: number, pct: number) => roundHalfAway((cents * pct) / 100);
const withPct = (cents: number, pct: number) => roundHalfAway((cents * (100 + pct)) / 100);
const atMargin = (cents: number, pct: number) => roundHalfAway((cents * 100) / (100 - pct));

const same = (a: string | null | undefined, b: string) => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

export function inScope(scope: Scope, l: { lineId: string | null; category: Category; snap?: SnapLine }): boolean {
  const s = l.snap;
  switch (scope.kind) {
    case 'all_product': return l.category === 'product';
    case 'category': return l.category === scope.category;
    case 'manufacturer': return !!s && same(s.manufacturer, scope.name);
    case 'product_type': return !!s && same(s.productType, scope.productType);
    case 'spec_section': return !!s && same(s.specSection, scope.section);
    case 'lines': return l.lineId != null && scope.lineIds.includes(l.lineId);
  }
}

const sum = (ls: Line[], f: (l: Line) => number) => ls.reduce((a, l) => a + f(l), 0);

function priceVariation(variationId: string, snapLines: SnapLine[], all: Indexed[]): PricedVariation {
  const ops = <T extends PricingOp['type']>(t: T) => all.filter(x => x.op.type === t) as { op: OpOf<T>; i: number }[];
  const lines: Line[] = snapLines.map(s => ({
    key: s.id, lineId: s.id, label: s.description, category: s.category,
    costCents: s.netExtCents, sellCents: s.netExtCents, opIndex: null, snap: s,
  }));
  const quote = () => lines.filter(l => l.snap);
  const added = (i: number, label: string, category: Category, costCents: number, sellCents: number) =>
    lines.push({ key: `op-${i}`, lineId: null, label, category, costCents, sellCents, opIndex: i });
  const set = (l: Line, sellCents: number, i: number) => { l.sellCents = sellCents; l.opIndex = i; };

  // 1. Markup and margin on quote lines.
  for (const { op, i } of all) {
    if (op.type !== 'markup_pct' && op.type !== 'target_margin_pct') continue;
    for (const l of quote()) {
      if (inScope(op.scope, l)) set(l, op.type === 'markup_pct' ? withPct(l.costCents, op.pct) : atMargin(l.costCents, op.pct), i);
    }
  }

  // 2. Freight: one op total sits on the first freight line so several lines don't multiply it.
  for (const { op, i } of ops('freight')) {
    const freight = lines.filter(l => l.category === 'freight');
    // The carrier still bills us: keep the cost, charge nothing.
    if (op.remove) { freight.forEach(l => set(l, 0, i)); continue; }
    const sellCents = op.sellCents ?? op.costCents;
    if (!freight.length) { added(i, 'Freight', 'freight', op.costCents ?? 0, sellCents ?? 0); continue; }
    freight.forEach((l, n) => {
      if (op.costCents != null) l.costCents = n ? 0 : op.costCents;
      if (sellCents != null) set(l, n ? 0 : sellCents, i);
    });
  }

  // 3. Added lines in op order.
  for (const { op, i } of all) {
    if (op.type === 'labor') {
      const cost = roundHalfAway(op.crew * op.ratePerDayCents * op.days);
      added(i, op.label ?? 'Installation', 'labor', cost, withPct(cost, op.markupPct ?? 0));
    } else if (op.type === 'fixed_line') {
      added(i, op.label, 'other', op.costCents ?? 0, op.sellCents);
    } else if (op.type === 'per_unit_charge') {
      // A discount row ("1 × −$500") isn't a unit; a returned unit ("−1 × $500") still comes off the count.
      const qty = sum(quote().filter(l => inScope(op.scope, l) && !(l.snap!.netExtCents < 0 && l.snap!.quantity > 0)), l => l.snap!.quantity);
      added(i, op.label, 'other', roundHalfAway(qty * (op.costPerUnitCents ?? 0)), roundHalfAway(qty * op.amountPerUnitCents));
    }
  }

  // 4. Overrides.
  for (const { op, i } of ops('override_line')) {
    const l = lines.find(x => x.lineId === op.lineId);
    if (l) set(l, op.sellCents, i);
  }

  // 5. Rounding.
  for (const { op, i } of ops('round')) {
    if (op.toCents <= 0) continue;
    for (const l of lines) if (inScope(op.scope, l)) set(l, roundHalfAway(l.sellCents / op.toCents) * op.toCents, i);
  }

  // 6. Discounts.
  for (const { op, i } of ops('discount')) {
    const base = sum(lines.filter(l => inScope(op.scope, l)), l => l.sellCents);
    const off = op.pct != null ? pctOf(base, op.pct) : op.amountCents ?? 0;
    added(i, op.label ?? (op.pct != null ? `Discount ${op.pct}%` : 'Discount'), 'fee', 0, -off || 0);
  }

  // 7. Target total: scale adjust lines, leftover cents on the largest so the total is exact.
  for (const { op, i } of ops('target_total')) {
    const adj = lines.filter(l => inScope(op.adjust, l));
    const adjSell = sum(adj, l => l.sellCents);
    if (!adj.length || adjSell === 0) continue;
    const want = op.totalCents - (sum(lines, l => l.sellCents) - adjSell);
    adj.forEach(l => set(l, roundHalfAway((l.sellCents * want) / adjSell), i));
    const largest = adj.reduce((a, l) => (l.sellCents > a.sellCents ? l : a));
    largest.sellCents += want - sum(adj, l => l.sellCents);
  }

  // 8. Tax: one line, last op wins.
  const tax = ops('tax').at(-1);
  if (tax) {
    const base = sum(lines.filter(l => inScope(tax.op.scope ?? { kind: 'all_product' }, l)), l => l.sellCents);
    added(tax.i, `Tax ${tax.op.pct}%`, 'tax', 0, pctOf(base, tax.op.pct));
  }

  const out: PricedLine[] = lines.map(({ snap: _s, ...l }) => l);
  const costCents = sum(lines, l => l.costCents);
  const sellCents = sum(lines, l => l.sellCents);
  // Vendor tax on the quote is a pass-through cost; only our tax op's line is tax.
  const taxCents = sum(lines.filter(l => l.category === 'tax' && !l.snap), l => l.sellCents);
  const profitCents = sellCents - taxCents - costCents;
  const net = sellCents - taxCents;
  return { variationId, lines: out, costCents, sellCents, taxCents, profitCents, margin: net ? profitCents / net : 0 };
}

export function price(snap: Snapshot, ops: PricingOp[]): Priced {
  const indexed = ops.map((op, i) => ({ op, i }));
  return {
    variations: snap.variations.map(v => priceVariation(
      v.id,
      snap.lines.filter(l => l.variationId === v.id),
      indexed.filter(x => !x.op.variationId || x.op.variationId === v.id),
    )),
  };
}

// Same money line for line; compares fields, not JSON, since jsonb reorders keys.
export function samePriced(a: Priced, b: Priced): boolean {
  const vb = b.variations ?? [];
  return a.variations.length === vb.length && a.variations.every((v, i) => {
    const w = vb[i];
    return !!w && v.variationId === w.variationId && v.costCents === w.costCents && v.sellCents === w.sellCents
      && v.taxCents === w.taxCents && v.lines.length === w.lines?.length
      && v.lines.every((l, j) => {
        const m = w.lines[j];
        return !!m && l.key === m.key && l.costCents === m.costCents && l.sellCents === m.sellCents;
      });
  });
}
