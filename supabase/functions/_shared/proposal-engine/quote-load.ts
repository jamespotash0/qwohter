// A document request, checked, and the stored quote it is written from. Pure: the edge function does the reading.
import { LOCKED } from '../bid/lock.ts';
import type { Priced, PricingOp, Snapshot } from '../bid/types.ts';
import { buildQuoteView } from './quote-view.ts';
import type { EngineRequest, KitTerms, LoadedProposal, OrgRow, Refusal } from './types.ts';

const MAX_INSTRUCTION = 4000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const bad = (error: string): Refusal => ({ status: 400, error });

/** Keeps the known fields only: figures always come from the stored version, never from the browser. */
export function requestFrom(body: unknown): EngineRequest | Refusal {
  const b = (body ?? {}) as Record<string, unknown>;
  const text = (v: unknown): v is string | undefined | null => v == null || typeof v === 'string';
  if (typeof b.proposalId !== 'string' || !UUID.test(b.proposalId)) return bad('proposalId is required');
  if (!text(b.variationId) || (b.variationId && !UUID.test(b.variationId))) return bad('variationId must be an id');
  if (!text(b.today)) return bad('today must be text');
  if (!text(b.instruction) || (b.instruction ?? '').length > MAX_INSTRUCTION) return bad(`instruction must be text of at most ${MAX_INSTRUCTION} characters.`);
  if (!text(b.selectionBlockId) || (b.selectionBlockId && !/^[\w-]{1,100}$/.test(b.selectionBlockId))) return bad('selectionBlockId must be a block id');
  const blockId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,100}$/.test(v);
  const e = b.edit as { blockId?: unknown; changes?: unknown } | undefined;
  const changes = Array.isArray(e?.changes) ? e!.changes as Array<{ before?: unknown; after?: unknown }> : [];
  if (e != null && (!blockId(e.blockId) || !changes.length || changes.length > 100
    || !changes.every((c) => typeof c?.before === 'string' && typeof c?.after === 'string' && c.before.length <= MAX_INSTRUCTION && c.after.length <= MAX_INSTRUCTION))) {
    return bad('edit must name a part and its changed text');
  }
  const r = b.revert as { renderId?: unknown; blockIds?: unknown } | undefined;
  if (r != null && (typeof r.renderId !== 'string' || !UUID.test(r.renderId) || !Array.isArray(r.blockIds) || !r.blockIds.length || r.blockIds.length > 200 || !r.blockIds.every(blockId))) {
    return bad('revert must name a render and its parts');
  }
  if ((e != null && r != null) || ((e != null || r != null) && b.instruction)) return bad('send one change at a time');
  return {
    proposalId: b.proposalId, variationId: b.variationId || undefined, today: b.today || undefined,
    instruction: b.instruction?.trim() || undefined, selectionBlockId: b.selectionBlockId || undefined, redraft: b.redraft === true,
    ...(e != null ? { edit: { blockId: e.blockId as string, changes: changes as { before: string; after: string }[] } } : {}),
    ...(r != null ? { revert: { renderId: r.renderId as string, blockIds: r.blockIds as string[] } } : {}),
  };
}

/** The dealer's own date prints on the document; a day either side covers every time zone. */
export function quoteRequestError(req: EngineRequest, now: Date): Refusal | null {
  if (!req.variationId) return bad('variationId is required for this proposal');
  const near = [-1, 0, 1].map((d) => new Date(now.getTime() + d * 86_400_000).toISOString().slice(0, 10));
  return req.today && near.includes(req.today) ? null : bad('today must be the current date, as YYYY-MM-DD');
}

export interface QuoteRows {
  row: { proposal_number: string | null; project_name: string | null; job_location: string | null; due_date: string | null; client_name: string | null; client_company: string | null;
    client_address?: string | null; contact_name?: string | null; contact_email?: string | null };
  orgId: string;
  /** logo_data holds the logo's reference here, not the image. */
  org: OrgRow;
  logo: string;
  /** The proposal's current version, or null when it was never priced. */
  version: { id: string; number: number; snapshot: Snapshot; ops: PricingOp[]; totals: Priced } | null;
  hasVariation: boolean;
  locked: boolean;
  terms: KitTerms;
  req: EngineRequest;
}

export function quoteDocument({ row, orgId, org, logo, version, hasVariation, locked, terms, req }: QuoteRows): LoadedProposal | Refusal {
  const variationId = req.variationId!;
  if (locked) return { status: 409, error: LOCKED };
  // Checked before the model runs: the document could not be saved for a variation that is gone.
  if (!hasVariation) return { status: 404, error: 'That variation is no longer on this proposal.' };
  const priced = version?.snapshot.variations.some((v) => v.id === variationId) && version.totals.variations.some((v) => v.variationId === variationId);
  if (!version || !priced) return { status: 409, error: 'Price this proposal first.' };
  const viewWith = (t: KitTerms) => buildQuoteView({
    proposal: { ...row, proposal_number: row.proposal_number ?? '' }, client: { name: row.client_name ?? '', company: row.client_company ?? '', address: row.client_address ?? '' },
    contact: { name: row.contact_name ?? '', email: row.contact_email ?? '' },
    version, variationId, terms: t, today: req.today!, org,
  });
  return {
    orgId, view: viewWith(terms), logo,
    quote: {
      variationId, versionId: version.id, otherNames: version.snapshot.variations.filter((v) => v.id !== variationId).map((v) => v.name),
      terms, withTerms: (own) => viewWith({ ...terms, ...own }),
    },
  };
}
