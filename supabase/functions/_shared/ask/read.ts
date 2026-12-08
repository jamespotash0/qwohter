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

// A quoting-flow proposal (flow 'quote'); it opens in the workspace.
export const shapeBid = (b: R, totals?: Priced | null) => ({
  id: b.id, name: b.project_name || b.proposal_number, label: labelOf(b.proposal_number, b.project_name), proposal_number: b.proposal_number,
  status: b.status, client: b.client_company ?? b.client_name ?? null, due_date: b.due_date ?? null,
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

export const shapeWork = (w: R) => ({
  id: w.site_visit_id, name: w.site_visit_number || w.work_type, type: w.work_type, status: w.status,
  start: w.scheduled_start ?? null, end: w.scheduled_end ?? null, crew: w.crew_name ?? w.subcontractor_name ?? null,
  site: w.site_name ?? null, href: hrefFor('project', String(w.project_id)),
});

// Rows join project_tasks to its assignee and, through the project, its proposal.
export const shapeTask = (t: R & { assignee?: R | null; project?: { proposals?: R | null } | null }) => ({
  id: t.id, name: t.title, label: labelOf(t.reference, t.title, 'Task'), status: t.status, priority: t.priority, due_date: t.due_date ?? null,
  assigned_to: t.assignee?.full_name ?? t.assignee?.email ?? null,
  project: t.project?.proposals ? labelOf(t.project.proposals.proposal_number, t.project.proposals.project_name) : null,
  href: `/task-board?task=${encodeURIComponent(String(t.reference ?? t.id))}`,
});

// Escapes characters that break a PostgREST or() filter or an ilike pattern.
export const likePattern = (q: string) => `%${q.replace(/[%_\\,()*]/g, ' ').trim()}%`;

// Counts since a date, by when each step happened; win rate is won over decided (won + lost).
export function bidStats(bids: R[], since: string) {
  const after = (d: unknown) => typeof d === 'string' && d >= since;
  const won = bids.filter((b) => after(b.won_at)).length;
  const lost = bids.filter((b) => after(b.rejected_at)).length;
  return {
    since,
    sent: bids.filter((b) => after(b.submitted_at)).length,
    won, lost,
    win_rate_display: won + lost ? `${Math.round((won / (won + lost)) * 100)}%` : null,
    out_with_customer_now: bids.filter((b) => b.status === 'Submitted').length,
    in_draft_now: bids.filter((b) => b.status === 'Draft').length,
    on_hold_now: bids.filter((b) => b.status === 'On-Hold').length,
  };
}
