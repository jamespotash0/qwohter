import type { Flag, LineStatus } from './types.ts';

/** What stops a bid from being sent. Empty means sendable. */
export function bidBlockers(
  docs: { name: string; check_result: { ok: boolean; flags: Flag[]; accepted_by?: string | null } }[],
  lines: { status: LineStatus }[],
): string[] {
  const out: string[] = [];
  for (const d of docs) {
    if (d.check_result.ok || d.check_result.accepted_by) continue;
    for (const f of d.check_result.flags) out.push(`${d.name}: ${f.message}`);
  }
  const review = lines.filter(l => l.status === 'needs_review').length;
  const reprice = lines.filter(l => l.status === 'needs_reprice').length;
  if (review) out.push(`${review} lines need review.`);
  if (reprice) out.push(`${reprice} lines need a new manufacturer price.`);
  return out;
}
