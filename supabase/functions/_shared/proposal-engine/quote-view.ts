// A priced, frozen quote version -> the formatted view a template fills from.
// Only sell figures go in: cost, profit, margin and list prices never reach the view or the model.
import type { PricedLine, Snapshot, SnapLine, Priced } from '../bid/types.ts';
import { fmtCents, roundHalfAway } from '../bid/money.ts';
import { counted, fmtDate } from './format.ts';
import { key } from './view.ts';
import type { ItemView, KitTerms, OrgRow, ProposalView } from './types.ts';

interface Input {
  proposal: { proposal_number: string; project_name: string | null; job_location: string | null; due_date: string | null };
  client: { name: string; company: string };
  version: { number: number; snapshot: Snapshot; totals: Priced };
  variationId: string;
  terms: KitTerms;
  today: string; // YYYY-MM-DD
  org: OrgRow;
}

const s = (v: unknown): string => (v == null ? '' : String(v));

function itemView(l: SnapLine, sellCents: number): ItemView {
  return {
    name: l.description, alias: '', quantity: s(l.quantity), unit: s(l.unit), description: '',
    manufacturer: s(l.manufacturer), series: '', model: s(l.partNumber),
    width: '', height: '', thickness: '', stc: '', finish: '', color: '', trim: '', face: '', core: '',
    trackType: '', stacking: '', sealsTop: '', sealsBottom: '', panelCount: '',
    price: fmtCents(sellCents), options: l.options.join('\n'), tag: s(l.tag),
  };
}

const addDays = (iso: string, days: number): string => {
  const t = new Date(`${iso}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
};

export function buildQuoteView(input: Input): ProposalView {
  const { proposal, client, version, variationId, terms, today, org } = input;
  const variations = [...version.snapshot.variations].sort((a, b) => a.sort - b.sort);
  const pos = variations.findIndex((v) => v.id === variationId);
  const variation = variations[pos];
  const priced = version.totals.variations.find((v) => v.variationId === variationId);
  if (!variation || !priced) throw new Error('That variation is not in this version.');

  const snapById = new Map(version.snapshot.lines.map((l) => [l.id, l]));
  // Our own tax op's line is the tax; a vendor's tax line on the quote is just another charge.
  const isTax = (l: PricedLine) => l.category === 'tax' && l.lineId === null;
  const body = priced.lines.filter((l) => !isTax(l));
  const productLines = body.filter((l) => l.category === 'product');
  // A zero freight line is a removed or secondary one; showing "Freight $0.00" would only confuse.
  const charges = body.filter((l) => l.category !== 'product' && !(l.category === 'freight' && l.sellCents === 0));

  const sectionLines = [
    { id: 'products', name: variation.name, total: productLines.reduce((a, l) => a + l.sellCents, 0) },
    ...charges.map((l) => ({ id: key(l.key), name: l.label, total: l.sellCents })),
  ];
  // Dropped zero-freight lines add nothing, so these still sum to the variation's pre-tax sell.
  const sub = sectionLines.reduce((a, x) => a + x.total, 0);
  const total = sub + priced.taxCents;

  const items = productLines.map((l) => [key(l.key), snapById.get(l.key)] as const).filter(([, snap]) => snap);
  const sellOf = new Map(productLines.map((l) => [l.key, l.sellCents]));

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
    itemOrder: items.map(([k]) => k),
    items: Object.fromEntries(items.map(([k, snap]) => [k, itemView(snap!, sellOf.get(snap!.id) ?? 0)])),
    itemCount: { words: counted(items.length) },
    terms: {
      depositPct: hasDeposit ? s(terms.depositPct) : '',
      depositAmount: hasDeposit ? fmtCents(deposit) : '',
      balanceAmount: hasDeposit ? fmtCents(total - deposit) : '',
      validityDays: terms.validityDays ? s(terms.validityDays) : '',
      paymentTerms: s(terms.paymentTerms),
    },
    pricing: {
      subtotal: fmtCents(sub), tax: fmtCents(priced.taxCents), total: fmtCents(total),
      sections: Object.fromEntries(sectionLines.map((x) => [x.id, { name: x.name, total: fmtCents(x.total) }])),
      sectionOrder: sectionLines.map((x) => x.id),
    },
    leadTimes: {}, leadTimeOrder: [], misc: {},
  };
}
