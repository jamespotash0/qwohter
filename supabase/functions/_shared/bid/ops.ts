// Pricing ops from the model: flat schema, conversion to typed ops, validation and labels.
import type { Category, PricingOp, Scope, Snapshot } from './types.ts';
import { fmtCents, toCents } from './money.ts';
import { inScope } from './pricing.ts';

const CATEGORIES: Category[] = ['product', 'freight', 'labor', 'fee', 'tax', 'other'];
const TYPES: PricingOp['type'][] = ['markup_pct', 'target_margin_pct', 'labor', 'fixed_line', 'per_unit_charge',
  'discount', 'freight', 'round', 'target_total', 'override_line', 'tax'];
const SCOPE_KINDS: Scope['kind'][] = ['all_product', 'manufacturer', 'category', 'product_type', 'spec_section', 'lines'];

const str = { type: 'string' };
const num = { type: 'number' };
const nullable = (t: Record<string, unknown>) => ({ anyOf: [t, { type: 'null' }] });
const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const SCOPE_SCHEMA = obj({
  kind: { type: 'string', enum: SCOPE_KINDS }, name: nullable(str), category: nullable({ type: 'string', enum: CATEGORIES }),
  productType: nullable(str), section: nullable(str), lineIds: nullable({ type: 'array', items: str }),
});

// Flat, not a union: structured output fills a flat object more reliably. Money is in dollars.
export const OP_SCHEMA = obj({
  type: { type: 'string', enum: TYPES }, variationId: nullable(str), scope: nullable(SCOPE_SCHEMA),
  pct: nullable(num), crew: nullable(num), ratePerDay: nullable(num), days: nullable(num), markupPct: nullable(num),
  label: nullable(str), cost: nullable(num), sell: nullable(num), amountPerUnit: nullable(num), costPerUnit: nullable(num),
  amount: nullable(num), remove: nullable({ type: 'boolean' }), roundTo: nullable(num), total: nullable(num),
  adjust: nullable(SCOPE_SCHEMA), lineId: nullable(str),
});

type Raw = Record<string, unknown>;
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
const cents = (v: unknown) => (n(v) == null ? undefined : toCents(n(v)) ?? undefined);
const opt = <T extends Raw>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function toScope(raw: unknown): Scope | undefined {
  const r = (raw ?? {}) as Raw;
  const name = s(r.name);
  switch (r.kind) {
    case 'all_product': return { kind: 'all_product' };
    case 'manufacturer': return name ? { kind: 'manufacturer', name } : undefined;
    case 'category': return CATEGORIES.includes(r.category as Category) ? { kind: 'category', category: r.category as Category } : undefined;
    case 'product_type': { const v = s(r.productType) ?? name; return v ? { kind: 'product_type', productType: v } : undefined; }
    case 'spec_section': { const v = s(r.section) ?? name; return v ? { kind: 'spec_section', section: v } : undefined; }
    case 'lines': return Array.isArray(r.lineIds) && r.lineIds.length ? { kind: 'lines', lineIds: r.lineIds.map(String) } : undefined;
    default: return undefined;
  }
}

// Returns the op, or the error message when a required field is missing.
function toOp(r: Raw): PricingOp | string {
  const base = opt({ variationId: s(r.variationId) });
  const scope = toScope(r.scope);
  const pct = n(r.pct);
  switch (r.type) {
    case 'markup_pct':
    case 'target_margin_pct':
      return scope && pct != null ? { ...base, type: r.type, scope, pct } : `${r.type === 'markup_pct' ? 'Markup' : 'Margin'} needs a scope and a percent.`;
    case 'labor': {
      const crew = n(r.crew), ratePerDayCents = cents(r.ratePerDay), days = n(r.days);
      if (crew == null || ratePerDayCents == null || days == null) return 'Labor needs crew, rate per day and days.';
      return { ...base, type: 'labor', crew, ratePerDayCents, days, ...opt({ markupPct: n(r.markupPct), label: s(r.label) }) };
    }
    case 'fixed_line': {
      const label = s(r.label), sellCents = cents(r.sell);
      if (!label || sellCents == null) return 'A fixed line needs a label and a sell price.';
      return { ...base, type: 'fixed_line', label, sellCents, ...opt({ costCents: cents(r.cost) }) };
    }
    case 'per_unit_charge': {
      const label = s(r.label), amountPerUnitCents = cents(r.amountPerUnit);
      if (!scope || !label || amountPerUnitCents == null) return 'A per-unit charge needs a scope, a label and an amount per unit.';
      return { ...base, type: 'per_unit_charge', scope, label, amountPerUnitCents, ...opt({ costPerUnitCents: cents(r.costPerUnit) }) };
    }
    case 'discount': {
      const amountCents = cents(r.amount);
      if (!scope || (pct == null) === (amountCents == null)) return 'A discount needs a scope and either a percent or an amount.';
      return { ...base, type: 'discount', scope, ...opt({ pct, amountCents, label: s(r.label) }) };
    }
    case 'freight': {
      const op = opt({ costCents: cents(r.cost), sellCents: cents(r.sell), remove: r.remove === true || undefined });
      if (!op.remove && op.costCents == null && op.sellCents == null) return 'Freight needs a cost, a sell or remove.';
      return { ...base, type: 'freight', ...op };
    }
    case 'round': {
      const to = cents(r.roundTo);
      return scope && to && to > 0 ? { ...base, type: 'round', scope, toCents: to } : 'Rounding needs a scope and an amount to round to.';
    }
    case 'target_total': {
      const adjust = toScope(r.adjust), totalCents = cents(r.total);
      return adjust && totalCents != null ? { ...base, type: 'target_total', totalCents, adjust } : 'A target total needs a total and the lines to adjust.';
    }
    case 'override_line': {
      const lineId = s(r.lineId), sellCents = cents(r.sell);
      return lineId && sellCents != null ? { ...base, type: 'override_line', lineId, sellCents } : 'An override needs a line and a sell price.';
    }
    case 'tax':
      return pct != null ? { ...base, type: 'tax', pct, ...opt({ scope }) } : 'Tax needs a percent.';
    default:
      return `Unknown op type ${String(r.type)}.`;
  }
}

export function toOps(raw: unknown[]): { ops: PricingOp[] } | { errors: string[] } {
  const res = raw.map(r => toOp((r ?? {}) as Raw));
  const errors = res.filter((r): r is string => typeof r === 'string');
  return errors.length ? { errors } : { ops: res as PricingOp[] };
}

const RAW_KEYS: Record<string, string> = {
  ratePerDayCents: 'ratePerDay', costCents: 'cost', sellCents: 'sell', amountPerUnitCents: 'amountPerUnit',
  costPerUnitCents: 'costPerUnit', amountCents: 'amount', toCents: 'roundTo', totalCents: 'total',
};
// Inverse of toOps, so the model can be shown the current ops in the form it must reply in.
export const toRawOps = (ops: PricingOp[]): Raw[] => ops.map(op => Object.fromEntries(Object.entries(op).map(([k, v]) =>
  RAW_KEYS[k] ? [RAW_KEYS[k], (v as number) / 100] : [k, v])));

const SCOPE_NAMES: Record<Scope['kind'], string> = {
  all_product: 'product', manufacturer: 'manufacturer', category: 'category', product_type: 'product type', spec_section: 'spec section', lines: 'lines',
};
const scopeValue = (sc: Scope) => {
  switch (sc.kind) {
    case 'all_product': return '';
    case 'manufacturer': return sc.name;
    case 'category': return sc.category;
    case 'product_type': return sc.productType;
    case 'spec_section': return sc.section;
    case 'lines': return sc.lineIds.join(', ');
  }
};

const TAX_SCOPE = 'Tax lines from the manufacturer pass through at cost; use the tax step to charge sales tax.';

export function validateOps(ops: PricingOp[], snap: Snapshot): string[] {
  const errs: string[] = [];
  for (const op of ops) {
    if (op.variationId && !snap.variations.some(v => v.id === op.variationId)) { errs.push(`Unknown variation ${op.variationId}.`); continue; }
    const lines = snap.lines.filter(l => !op.variationId || l.variationId === op.variationId);
    const lineIds = new Set(lines.map(l => l.id));
    const checkScope = (sc: Scope) => {
      if (sc.kind === 'category' && sc.category === 'tax') return errs.push(TAX_SCOPE);
      if (sc.kind === 'lines') return sc.lineIds.forEach(id => lineIds.has(id) || errs.push(`Unknown line ${id}.`));
      if (lines.some(l => inScope(sc, { lineId: l.id, category: l.category, snap: l }))) return;
      errs.push(sc.kind === 'all_product' ? 'No product lines.' : `No lines match ${SCOPE_NAMES[sc.kind]} "${scopeValue(sc)}".`);
    };
    if (op.type === 'target_margin_pct' && op.pct >= 100) errs.push('Margin must be below 100%.');
    if (op.type === 'labor' && !(op.crew > 0 && op.ratePerDayCents > 0 && op.days > 0)) errs.push('Labor needs crew, rate per day and days.');
    if (op.type === 'override_line' && !lineIds.has(op.lineId)) errs.push(`Unknown line ${op.lineId}.`);
    if (op.type === 'target_total') {
      checkScope(op.adjust);
      const adj = lines.filter(l => inScope(op.adjust, { lineId: l.id, category: l.category, snap: l }));
      if (adj.length && adj.reduce((a, l) => a + l.netExtCents, 0) === 0) errs.push("Can't reach that total: the lines it adjusts have no cost.");
    }
    else if ('scope' in op && op.scope) checkScope(op.scope);
  }
  return errs;
}

const scopeLabel = (sc: Scope, snap: Snapshot) => {
  if (sc.kind === 'all_product') return 'Product';
  if (sc.kind === 'lines') {
    const one = sc.lineIds.length === 1 && snap.lines.find(l => l.id === sc.lineIds[0]);
    return one ? one.description : `${sc.lineIds.length} lines`;
  }
  const v = scopeValue(sc);
  return sc.kind === 'spec_section' ? `Section ${v}` : v.charAt(0).toUpperCase() + v.slice(1);
};

function describe(op: PricingOp, snap: Snapshot): string {
  switch (op.type) {
    case 'markup_pct': return `${scopeLabel(op.scope, snap)} markup ${op.pct}%`;
    case 'target_margin_pct': return `${scopeLabel(op.scope, snap)} margin ${op.pct}%`;
    case 'labor':
      return `${op.label ?? 'Labor'} ${op.crew} × ${fmtCents(op.ratePerDayCents)}/day × ${op.days} days${op.markupPct ? `, +${op.markupPct}%` : ''}`;
    case 'fixed_line': return `${op.label} ${fmtCents(op.sellCents)}`;
    case 'per_unit_charge': return `${op.label} ${fmtCents(op.amountPerUnitCents)}/unit on ${scopeLabel(op.scope, snap)}`;
    case 'discount':
      return `${scopeLabel(op.scope, snap)} discount ${op.pct != null ? `${op.pct}%` : fmtCents(op.amountCents ?? 0)}`;
    case 'freight':
      if (op.remove) return 'Freight removed';
      return `Freight ${fmtCents(op.sellCents ?? op.costCents ?? 0)}`;
    case 'round': return `Round ${scopeLabel(op.scope, snap)} to ${fmtCents(op.toCents)}`;
    case 'target_total': return `Total ${fmtCents(op.totalCents)}, adjusting ${scopeLabel(op.adjust, snap)}`;
    case 'override_line': {
      const l = snap.lines.find(x => x.id === op.lineId);
      return `${l?.description ?? 'Line'} at ${fmtCents(op.sellCents)}`;
    }
    case 'tax': return `Tax ${op.pct}%${op.scope ? ` on ${scopeLabel(op.scope, snap)}` : ''}`;
  }
}

export function opLabel(op: PricingOp, snap: Snapshot): string {
  const v = op.variationId && snap.variations.find(x => x.id === op.variationId);
  return v ? `${describe(op, snap)} (${v.name})` : describe(op, snap);
}
