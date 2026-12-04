import type { Flag, LineStatus } from './types.ts';
import { documentBlockers } from './blockers.ts';

type Doc = { id: string; name: string; status: string; kind: string; check_result: { ok: boolean; flags: Flag[]; accepted_by?: string | null } | null };
type Line = { status: LineStatus; source_document_id: string | null };

/** What stops a bid from being sent. Empty means sendable. Lines are all live lines, ok ones included. */
export function bidBlockers(docs: Doc[], lines: Line[]): string[] {
  const out = documentBlockers(docs, lines);
  for (const d of docs) {
    if (!d.check_result || d.check_result.ok || d.check_result.accepted_by) continue;
    for (const f of d.check_result.flags) out.push(`${d.name}: ${f.message}`);
  }
  const review = lines.filter(l => l.status === 'needs_review').length;
  const reprice = lines.filter(l => l.status === 'needs_reprice').length;
  if (review) out.push(review === 1 ? '1 line needs review.' : `${review} lines need review.`);
  if (reprice) out.push(reprice === 1 ? '1 line needs a new manufacturer price.' : `${reprice} lines need a new manufacturer price.`);
  return out;
}
