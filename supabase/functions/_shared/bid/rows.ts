// Maps extracted lines to proposal_lines insert rows.
import type { CheckResult, Extraction } from './types.ts';

export function toLineRows(
  ex: Extraction, check: CheckResult,
  ids: { orgId: string; bidId: string; variationId: string; documentId: string },
): Record<string, unknown>[] {
  // no_totals says nothing about any one line.
  const flagged = new Set(check.flags.filter(f => f.code !== 'no_totals').flatMap(f => f.lineIndexes));
  return ex.lines.map((l, i) => ({
    organization_id: ids.orgId, proposal_id: ids.bidId, variation_id: ids.variationId, source_document_id: ids.documentId,
    source_ref: l.source, manufacturer: l.manufacturer, part_number: l.partNumber, description: l.description,
    options: l.options, tag: l.tag, quantity: l.quantity, unit: l.unit,
    list_unit_cents: l.listUnitCents, discount_pct: l.discountPct, net_unit_cents: l.netUnitCents, net_ext_cents: l.netExtCents,
    category: l.category, confidence: l.confidence, status: flagged.has(i) ? 'needs_review' : 'ok', line_no: i + 1,
  }));
}
