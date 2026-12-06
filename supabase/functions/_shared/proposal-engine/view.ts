// Saved proposal → the formatted values a template may reference.
// Prices come from the summary the Pricing tab saved via calculatePricing; nothing is recalculated here.
import { counted, countUnit, fmtDate, money } from './format.ts';
import type { ItemView, OrgRow, ProposalRow, ProposalView } from './types.ts';

/* eslint-disable @typescript-eslint/no-explicit-any -- form_data is untyped JSONB */

const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
/** Slot paths allow [\w-]; ids are keys, so a removed item never shifts another item's values. */
export const key = (id: unknown): string => s(id).replace(/[^\w-]/g, '_');

function itemView(p: any, price: number): ItemView {
  const r = p.rawData ?? {};
  return {
    name: s(p.name), alias: s(p.alias), quantity: s(p.quantity), unit: s(p.unit), description: s(p.description),
    manufacturer: s(r.manufacturer), series: s(r.series), model: s(r.model),
    width: s(r.dimensions?.width), height: s(r.dimensions?.height), thickness: s(r.dimensions?.thickness),
    stc: s(r.performanceRatings?.stc),
    finish: s(r.appearance?.finish), color: s(r.appearance?.color), trim: s(r.appearance?.trim),
    face: s(r.materials?.face), core: s(r.materials?.core),
    trackType: s(r.track?.type), stacking: s(r.stacking?.configuration),
    sealsTop: s(r.seals?.top), sealsBottom: s(r.seals?.bottom),
    panelCount: r.panelCount == null ? '' : counted(r.panelCount),
    price: money(price), options: '', tag: '',
  };
}

function infoView(info: any): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(info ?? {})) {
    if (typeof v === 'string' || typeof v === 'number') out[k] = s(v);
  }
  for (const k of ['proposalDate', 'validUntil', 'estimatedDueDate']) if (out[k]) out[k] = fmtDate(out[k]);
  out.isUnion = info?.isUnion ? 'Union' : 'Non-Union';
  out.isPrevailingWage = info?.isPrevailingWage ? 'Prevailing Wage Rates' : 'Standard Wage Rates';
  return out;
}

export function buildView(row: ProposalRow, org: OrgRow): ProposalView {
  const fd = row.form_data ?? {};
  const products: any[] = fd.products?.items ?? [];
  const sections: any[] = fd.pricing?.sections ?? [];
  const lines = sections.flatMap((sec) => sec.lineItems ?? []);
  const summary = fd.pricing?.summary ?? {};

  const linkedPrice = (p: any): number => {
    const linked = lines.filter((l) => l.sourceProductId === p.id);
    return linked.length ? linked.reduce((sum, l) => sum + (Number(l.sellPrice) || 0), 0) : Number(p.pricing?.totalPrice) || 0;
  };

  const phases: any[] = (fd.leadTimes?.sections ?? []).flatMap((sec: any) => sec.phases ?? []);
  const miscFields: any[] = fd.miscellaneous?.fields ?? [];

  return {
    company: {
      name: s(org.name), logo: s(org.logo_data), address: s(org.company_address),
      phone: s(org.phone_number), fax: s(org.fax_number), website: s(org.website),
    },
    proposal: {
      number: s(row.proposal_number),
      date: fd.info?.proposalDate ? fmtDate(fd.info.proposalDate) : '',
      validUntil: fd.info?.validUntil ? fmtDate(fd.info.validUntil) : '',
    },
    info: infoView(fd.info),
    itemOrder: products.map((p) => key(p.id)),
    items: Object.fromEntries(products.map((p) => [key(p.id), itemView(p, linkedPrice(p))])),
    itemCount: { words: counted(products.length) },
    terms: { depositPct: '', depositAmount: '', balanceAmount: '', validityDays: '', paymentTerms: '' },
    pricing: {
      subtotal: money(summary.subtotal), tax: money(summary.totalTax), total: money(summary.grandTotal),
      sections: Object.fromEntries(sections.map((sec) => [key(sec.id), {
        name: s(sec.name),
        total: money((sec.lineItems ?? []).reduce((sum: number, l: any) => sum + (Number(l.sellPrice) || 0), 0)),
      }])),
      sectionOrder: sections.map((sec) => key(sec.id)),
    },
    // Units are stored plural ("weeks"); countUnit adds the s back when the count isn't 1.
    leadTimes: Object.fromEntries(phases.map((ph) => [key(ph.id), {
      name: s(ph.phaseName),
      duration: s(ph.duration) ? countUnit(s(ph.duration), s(ph.durationUnit || 'weeks').replace(/s$/, '')) : '',
    }])),
    leadTimeOrder: phases.map((ph) => key(ph.id)),
    misc: Object.fromEntries(miscFields.map((f) => [key(f.id), { label: s(f.label), value: s(f.value) }])),
  };
}
