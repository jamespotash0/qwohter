// Pure shaping of rows into tool results: hrefs for links, `display` money strings, row cap.
import { fmtCents } from '../bid/money.ts';
import type { Priced } from '../bid/types.ts';

export const MAX_ROWS = 25;
export const cap = <T>(rows: T[] | null | undefined): T[] => (rows ?? []).slice(0, MAX_ROWS);

export const hrefFor = (type: 'bid' | 'proposal' | 'project' | 'contact' | 'company', id: string): string =>
  type === 'bid' ? `/bids/${id}` : type === 'proposal' ? `/proposals/${id}/edit` : type === 'project' ? `/projects/${id}` : '/contacts';

const money = (cents: number | null | undefined) => (typeof cents === 'number' ? { cents, display: fmtCents(cents) } : null);

type R = Record<string, unknown>;

// Link label: number then name, so same-named records can be told apart.
const labelOf = (num: unknown, name: unknown, fallback = 'Record') =>
  [num, name && name !== num ? name : null].filter(Boolean).join(' ') || fallback;

export function bidTotals(totals: Priced | null | undefined) {
  return (totals?.variations ?? []).map((v) => ({
    variation_id: v.variationId, sell: money(v.sellCents), cost: money(v.costCents), tax: money(v.taxCents),
    profit: money(v.profitCents), margin_display: `${(v.margin * 100).toFixed(1)}%`,
  }));
}

export const shapeBid = (b: R, totals?: Priced | null) => ({
  id: b.id, name: b.name || b.bid_number, label: labelOf(b.bid_number, b.name), bid_number: b.bid_number, status: b.status, due_date: b.due_date ?? null,
  href: hrefFor('bid', String(b.id)), ...(totals !== undefined ? { current_version_totals: bidTotals(totals) } : {}),
});

// total_value is the legacy dollar column, not cents.
export const shapeProposal = (p: R) => ({
  id: p.id, name: p.project_name || p.proposal_number, label: labelOf(p.proposal_number, p.project_name), proposal_number: p.proposal_number, client: p.client_name ?? null,
  status: p.status ?? null,
  total: typeof p.total_value === 'number' ? money(Math.round(p.total_value * 100)) : null,
  href: hrefFor('proposal', String(p.id)),
});

// A project has no name of its own; it takes its proposal's.
export const shapeProject = (p: R & { proposals?: R | null }) => ({
  id: p.id, name: p.proposals?.project_name || p.proposals?.proposal_number || 'Project',
  label: labelOf(p.proposals?.proposal_number, p.proposals?.project_name, 'Project'), client: p.proposals?.client_name ?? null,
  status: p.workflow_status, due_date: p.completion_date ?? null, href: hrefFor('project', String(p.id)),
});

export const shapeContact = (c: R) => ({
  id: c.id, name: c.full_name, company: c.company_name ?? null, emails: c.emails ?? [], href: hrefFor('contact', String(c.id)),
});

export const shapeCompany = (c: R) => ({ id: c.id, name: c.name, type: c.company_type ?? null, href: hrefFor('company', String(c.id)) });

export const shapeOrder = (o: R & { projects?: { proposals?: R | null } | null }) => ({
  id: o.id, name: o.order_number || o.projects?.proposals?.project_name || 'Order',
  label: labelOf(o.order_number, o.projects?.proposals?.project_name, 'Order'), status: o.status,
  requested_delivery_date: o.requested_delivery_date ?? null, href: hrefFor('project', String(o.project_id)),
});

export const shapeWork = (w: R) => ({
  id: w.work_order_id, name: w.work_order_number || w.work_type, type: w.work_type, status: w.status,
  start: w.scheduled_start ?? null, end: w.scheduled_end ?? null, crew: w.crew_name ?? w.subcontractor_name ?? null,
  site: w.site_name ?? null, href: hrefFor('project', String(w.project_id)),
});

// Escapes characters that break a PostgREST or() filter or an ilike pattern.
export const likePattern = (q: string) => `%${q.replace(/[%_\\,()*]/g, ' ').trim()}%`;
