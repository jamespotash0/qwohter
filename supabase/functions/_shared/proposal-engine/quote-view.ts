// A priced, frozen quote version -> the formatted view a template fills from.
// Only sell figures go in: cost, profit, margin and list prices never reach the view or the model.
import type { PricedLine, PricingOp, Snapshot, SnapLine, Priced } from '../bid/types.ts';
import { chargeCategory } from '../bid/charges.ts';
import { fmtCents, roundHalfAway } from '../bid/money.ts';
import { countUnit, counted, fmtDate } from './format.ts';
import { key } from './view.ts';
import type { ItemView, KitTerms, OrgRow, PriceRow, ProposalView } from './types.ts';

interface Input {
  proposal: { proposal_number: string; project_name: string | null; job_location: string | null; due_date: string | null };
  client: { name: string; company: string; address?: string };
  /** The dealer's person on this proposal. */
  contact?: { name: string; email: string };
  version: { number: number; snapshot: Snapshot; totals: Priced; ops: PricingOp[] };
  variationId: string;
  terms: KitTerms;
  today: string; // YYYY-MM-DD
  org: OrgRow;
}

const s = (v: unknown): string => (v == null ? '' : String(v));

function itemView(l: SnapLine, price: string): ItemView {
  return {
    name: l.description.trim() || s(l.partNumber).trim() || 'Item', alias: '', quantity: s(l.quantity), unit: s(l.unit), description: '',
    manufacturer: s(l.manufacturer), series: '', model: s(l.partNumber),
    width: '', height: '', thickness: '', stc: '', finish: '', color: '', trim: '', face: '', core: '',
    trackType: '', stacking: '', sealsTop: '', sealsBottom: '', panelCount: '',
    price, options: l.options.join('\n'), tag: s(l.tag),
  };
}

const isoRoundTrips = (iso: string): boolean => {
  try { return new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso; } catch { return false; }
};

const addDays = (iso: string, days: number): string => {
  const t = new Date(`${iso}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
};

// A dealer's label shows only if it says what the work is, never how it was priced.
const NUM = '(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|hundred|dozen|couple)';
const UNITS = '(?:days?|hrs?|hours?|man|men|workers?|installers?|techs?|technicians?|people|persons?|crews?)';
const SHOWS_PRICING = new RegExp(
  [`[$%×*]`, `\\b(?:markup|mark\\s*-?\\s*up|percent|percentage|pct|margin|profit|overhead|costs?|net|list|wholesale|crews?|rates?|hourly|per)\\b`,
    `/\\s*(?:day|hr|hour)`, `\\b(?:an|each|every|a)\\s+(?:hour|day)\\b`, `\\d\\s*(?:d|h)\\b`, `\\b${NUM}\\s*-?\\s*${UNITS}\\b`, `\\b${UNITS}\\s*(?:of|x|:)?\\s*${NUM}\\b`, `\\d\\s*x\\s*\\d`].join('|'), 'i');
const shown = (label: string | undefined, neutral: string): string => (label?.trim() && !SHOWS_PRICING.test(label) ? label.trim() : neutral);

// Short stable hash so labels that sanitize alike ("A & B", "A / B") keep distinct keys.
const hash = (s: string): string => { let h = 5381; for (const c of s) h = (h * 33 + c.charCodeAt(0)) >>> 0; return h.toString(36); };

/** Code words the terms, so no amount in them can be given another name. */
function termsSummary(t: { pct: string; deposit: string; balance: string; pay: string; days: string; until: string }): string {
  const money = [t.deposit && `the deposit is ${t.pct}% (${t.deposit})${t.balance ? ` and the balance is ${t.balance}` : ''}`, t.pay && `payment terms: ${t.pay.trim().replace(/\.+$/, '')}`].filter(Boolean).join('; ');
  return [money && `${money[0]!.toUpperCase()}${money.slice(1)}.`, t.days && `This proposal is valid for ${countUnit(t.days, 'day')}, until ${t.until}.`].filter(Boolean).join(' ');
}

type Kind = 'products' | 'freight' | 'labor' | 'charge' | 'discount';
interface Sec { kind: Kind; name: string; total: number }

export function buildQuoteView(input: Input): ProposalView {
  const { proposal, client, contact, version, variationId, terms, today, org } = input;
  // Round-trip catches 2026-02-31, which Date would silently roll into March.
  const real = /^\d{4}-\d{2}-\d{2}$/.test(today) && isoRoundTrips(today);
  if (!real) {
    throw new Error(`"today" must be a YYYY-MM-DD date, got "${today}".`);
  }
  const variations = [...version.snapshot.variations].sort((a, b) => a.sort - b.sort);
  const pos = variations.findIndex((v) => v.id === variationId);
  const variation = variations[pos];
  const priced = version.totals.variations.find((v) => v.variationId === variationId);
  if (!variation || !priced) throw new Error('That variation is not in this version.');

  const snapById = new Map(version.snapshot.lines.map((l) => [l.id, l]));
  const sumOf = (ls: PricedLine[]) => ls.reduce((a, l) => a + l.sellCents, 0);
  const products: PricedLine[] = [];
  const absorbed: PricedLine[] = [];
  const freight: PricedLine[] = [];
  const added: Sec[] = [];
  for (const l of priced.lines) {
    if (l.lineId === null) {
      const op = l.opIndex === null ? undefined : version.ops[l.opIndex];
      if (l.category === 'tax') continue; // our own tax line: reported as `tax`
      if (l.category === 'freight') freight.push(l);
      else if (op?.type === 'labor') added.push({ kind: 'labor', name: shown(op.label, 'Installation'), total: l.sellCents });
      else if (op?.type === 'discount') added.push({ kind: 'discount', name: shown(op.label, 'Discount'), total: l.sellCents });
      else added.push({ kind: 'charge', name: shown(l.label, op?.type === 'per_unit_charge' ? 'Additional charge' : 'Additional work'), total: l.sellCents });
    // Anything else on the manufacturer's quote is a pass-through cost; its own label would give away the dealer's net.
    } else {
      const snap = snapById.get(l.key);
      // Saved versions may hold charges filed as product; the import check catches them again here.
      const cat = l.category === 'product' && snap ? chargeCategory(snap) ?? 'product' : l.category;
      // A credit on the quote lowers the dealer's cost, so it is folded in, never shown as an item.
      (cat === 'product' && (snap?.netExtCents ?? 0) >= 0 ? products : cat === 'freight' ? freight : absorbed).push(l);
    }
  }

  const secs: Sec[] = [];
  const productTotal = sumOf(products) + sumOf(absorbed);
  // Absorbed lines must land somewhere or the sections stop adding up.
  if (products.length || absorbed.length) secs.push({ kind: 'products', name: variation.name.trim() || 'Products', total: productTotal });
  if (sumOf(freight) !== 0) secs.push({ kind: 'freight', name: 'Freight', total: sumOf(freight) });
  secs.push(...added);

  // Same kind and shown label is one section, so reordering steps can't move an amount between headings.
  const merged = new Map<string, Sec & { id: string }>();
  for (const x of secs) {
    const id = x.kind === 'products' || x.kind === 'freight' ? x.kind : `${x.kind}-${key(x.name.toLowerCase())}-${hash(x.name)}`;
    const m = merged.get(id);
    if (m) m.total += x.total; else merged.set(id, { id, ...x });
  }
  const sections = [...merged.values()];
  const sub = sections.reduce((a, x) => a + x.total, 0);
  const total = sub + priced.taxCents;

  const items = products.filter((l) => snapById.has(l.key));
  // With pass-through lines folded in, per-item prices would not add up to the section.
  const showPrices = absorbed.length === 0;

  const rows: PriceRow[] = [
    ...sections.map((x) => ({ kind: 'section' as const, label: x.name, amount: fmtCents(x.total) })),
    ...(priced.taxCents ? [{ kind: 'subtotal' as const, label: 'Subtotal', amount: fmtCents(sub) }, { kind: 'tax' as const, label: 'Tax', amount: fmtCents(priced.taxCents) }] : []),
    { kind: 'total', label: 'Total', amount: fmtCents(total) },
  ];

  const hasDeposit = terms.depositPct !== undefined;
  const deposit = hasDeposit ? roundHalfAway((total * terms.depositPct!) / 100) || 0 : 0;

  return {
    company: {
      name: s(org.name), logo: s(org.logo_data), address: s(org.company_address),
      phone: s(org.phone_number), fax: s(org.fax_number), website: s(org.website),
      contactName: s(contact?.name), contactEmail: s(contact?.email),
    },
    proposal: {
      number: variations.length > 1 ? `${proposal.proposal_number}.${pos + 1}` : proposal.proposal_number,
      date: fmtDate(today),
      validUntil: terms.validityDays ? fmtDate(addDays(today, terms.validityDays)) : '',
    },
    info: {
      projectName: s(proposal.project_name), jobLocation: s(proposal.job_location),
      clientName: s(client.name), clientCompany: s(client.company), clientAddress: s(client.address),
      proposalDate: fmtDate(today), estimatedDueDate: proposal.due_date ? fmtDate(proposal.due_date) : '',
    },
    itemOrder: items.map((l) => key(l.key)),
    items: Object.fromEntries(items.map((l) => [key(l.key), itemView(snapById.get(l.key)!, showPrices ? fmtCents(l.sellCents) : '')])),
    itemCount: { words: items.length ? counted(items.length) : '' },
    terms: {
      depositPct: hasDeposit ? s(terms.depositPct) : '',
      depositAmount: hasDeposit ? fmtCents(deposit) : '',
      balanceAmount: hasDeposit ? fmtCents(total - deposit) : '',
      validityDays: terms.validityDays ? s(terms.validityDays) : '',
      paymentTerms: s(terms.paymentTerms),
      summary: termsSummary({
        pct: s(terms.depositPct), deposit: deposit ? fmtCents(deposit) : '', balance: total !== deposit ? fmtCents(total - deposit) : '', pay: s(terms.paymentTerms),
        days: terms.validityDays ? s(terms.validityDays) : '', until: terms.validityDays ? fmtDate(addDays(today, terms.validityDays)) : '',
      }),
    },
    pricing: {
      subtotal: fmtCents(sub), tax: priced.taxCents ? fmtCents(priced.taxCents) : '', total: fmtCents(total),
      sections: Object.fromEntries(sections.map((x) => [x.id, { name: x.name, total: fmtCents(x.total) }])),
      sectionOrder: sections.map((x) => x.id), rows, itemPrices: items.length && showPrices ? 'yes' : '',
    },
    leadTimes: {}, leadTimeOrder: [], misc: {},
  };
}
