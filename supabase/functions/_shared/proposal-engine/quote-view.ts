// A priced, frozen quote version -> the formatted view a template fills from.
// Only sell figures go in: cost, profit, margin and list prices never reach the view or the model.
import type { PricedLine, PricingOp, Snapshot, SnapLine, Priced } from '../bid/types.ts';
import { fmtCents, roundHalfAway } from '../bid/money.ts';
import { counted, fmtDate } from './format.ts';
import { key } from './view.ts';
import type { ItemView, KitTerms, OrgRow, ProposalView } from './types.ts';

interface Input {
  proposal: { proposal_number: string; project_name: string | null; job_location: string | null; due_date: string | null };
  client: { name: string; company: string };
  version: { number: number; snapshot: Snapshot; totals: Priced; ops: PricingOp[] };
  variationId: string;
  terms: KitTerms;
  today: string; // YYYY-MM-DD
  org: OrgRow;
}

const s = (v: unknown): string => (v == null ? '' : String(v));

function itemView(l: SnapLine, price: string): ItemView {
  return {
    name: l.description, alias: '', quantity: s(l.quantity), unit: s(l.unit), description: '',
    manufacturer: s(l.manufacturer), series: '', model: s(l.partNumber),
    width: '', height: '', thickness: '', stc: '', finish: '', color: '', trim: '', face: '', core: '',
    trackType: '', stacking: '', sealsTop: '', sealsBottom: '', panelCount: '',
    price, options: l.options.join('\n'), tag: s(l.tag),
  };
}

const addDays = (iso: string, days: number): string => {
  const t = new Date(`${iso}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
};

// Labor labels that reveal how it was priced (amounts, rates, crew sizes) fall back to a plain word.
const SHOWS_PRICING = /[$×*%\d]|\b(crew|per|rate|hourly)\b|\/\s*(day|hr|hour)/i;
const laborLabel = (l?: string): string => (l && l.trim() && !SHOWS_PRICING.test(l) ? l.trim() : 'Installation');

type Kind = 'products' | 'freight' | 'labor' | 'charge' | 'discount';
interface Sec { kind: Kind; name: string; total: number }

export function buildQuoteView(input: Input): ProposalView {
  const { proposal, client, version, variationId, terms, today, org } = input;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || Number.isNaN(new Date(`${today}T00:00:00Z`).getTime())) {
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
      else if (op?.type === 'labor') added.push({ kind: 'labor', name: laborLabel(op.label), total: l.sellCents });
      else if (op?.type === 'discount') added.push({ kind: 'discount', name: op.label?.trim() || 'Discount', total: l.sellCents });
      else added.push({ kind: 'charge', name: l.label, total: l.sellCents });
    // Anything else on the manufacturer's quote is a pass-through cost; its own label would give away the dealer's net.
    } else if (l.category === 'product') products.push(l);
    else if (l.category === 'freight') freight.push(l);
    else absorbed.push(l);
  }

  const secs: Sec[] = [];
  const productTotal = sumOf(products) + sumOf(absorbed);
  // Absorbed lines must land somewhere or the sections stop adding up.
  if (products.length || absorbed.length) secs.push({ kind: 'products', name: variation.name, total: productTotal });
  if (sumOf(freight) !== 0) secs.push({ kind: 'freight', name: 'Freight', total: sumOf(freight) });
  secs.push(...added);

  const used = new Set<string>();
  const sections = secs.map((x) => {
    const base = x.kind === 'products' || x.kind === 'freight' ? x.kind : key(`${x.kind}-${x.name.toLowerCase()}`);
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return { id, ...x };
  });
  const sub = sections.reduce((a, x) => a + x.total, 0);
  const total = sub + priced.taxCents;

  const items = products.filter((l) => snapById.has(l.key));
  // With pass-through lines folded in, per-item prices would not add up to the section.
  const showPrices = absorbed.length === 0;

  const hasDeposit = terms.depositPct !== undefined;
  const deposit = hasDeposit ? roundHalfAway((total * terms.depositPct!) / 100) || 0 : 0;

  return {
    company: {
      name: s(org.name), logo: s(org.logo_data), address: s(org.company_address),
      phone: s(org.phone_number), fax: s(org.fax_number), website: s(org.website),
    },
    proposal: {
      number: variations.length > 1 ? `${proposal.proposal_number}.${pos + 1}` : proposal.proposal_number,
      date: fmtDate(today),
      validUntil: terms.validityDays ? fmtDate(addDays(today, terms.validityDays)) : '',
    },
    info: {
      projectName: s(proposal.project_name), jobLocation: s(proposal.job_location),
      clientName: s(client.name), clientCompany: s(client.company),
      proposalDate: fmtDate(today), estimatedDueDate: proposal.due_date ? fmtDate(proposal.due_date) : '',
    },
    itemOrder: items.map((l) => key(l.key)),
    items: Object.fromEntries(items.map((l) => [key(l.key), itemView(snapById.get(l.key)!, showPrices ? fmtCents(l.sellCents) : '')])),
    itemCount: { words: items.length ? counted(items.length) : 'NO' },
    terms: {
      depositPct: hasDeposit ? s(terms.depositPct) : '',
      depositAmount: hasDeposit ? fmtCents(deposit) : '',
      balanceAmount: hasDeposit ? fmtCents(total - deposit) : '',
      validityDays: terms.validityDays ? s(terms.validityDays) : '',
      paymentTerms: s(terms.paymentTerms),
    },
    pricing: {
      subtotal: fmtCents(sub), tax: priced.taxCents ? fmtCents(priced.taxCents) : '', total: fmtCents(total),
      sections: Object.fromEntries(sections.map((x) => [x.id, { name: x.name, total: fmtCents(x.total) }])),
      sectionOrder: sections.map((x) => x.id),
    },
    leadTimes: {}, leadTimeOrder: [], misc: {},
  };
}
