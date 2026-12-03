import type { IngestResult } from '@shared/bid/ingest.ts';
import type { FileKind } from '@shared/bid/extract.ts';

export type Expected = { files: Record<string, { kind: FileKind; subtotalCents?: number; totalCents?: number; lineCount?: number }> };
export type Verdict = 'pass' | 'flagged' | 'silent_mismatch' | 'no_expected';

// silent_mismatch = the check passed but the numbers are wrong: the failure the feature must never have.
export function scoreCase(results: IngestResult[], expected: Expected | null): { verdict: Verdict; notes: string[] } {
  if (!expected) return { verdict: 'no_expected', notes: [] };
  const notes: string[] = [];
  let verdict: Verdict = 'pass';
  const worsen = (v: Verdict) => { if (verdict === 'pass' || v === 'silent_mismatch') verdict = v; };

  for (const r of results) {
    const e = expected.files[r.name];
    if (!e) { notes.push(`${r.name}: not in expected`); worsen('flagged'); continue; }
    const diffs: string[] = [];
    if (r.kind !== e.kind) diffs.push(`kind ${r.kind} vs ${e.kind}`);
    const sum = r.extraction?.lines.reduce((s, l) => s + l.netExtCents, 0);
    if (e.subtotalCents !== undefined && sum !== e.subtotalCents) diffs.push(`sum ${sum ?? 'none'} vs ${e.subtotalCents}`);
    if (e.lineCount !== undefined && (r.extraction?.lines.length ?? 0) !== e.lineCount) diffs.push(`lines ${r.extraction?.lines.length ?? 0} vs ${e.lineCount}`);
    if (e.totalCents !== undefined && r.extraction?.totals.totalCents !== e.totalCents) diffs.push(`stated total ${r.extraction?.totals.totalCents ?? 'none'} vs ${e.totalCents}`);

    const explained = !!r.error || (r.check !== null && !r.check.ok);
    if (diffs.length) {
      notes.push(`${r.name}: ${diffs.join('; ')}${explained ? ' (flagged)' : ''}`);
      worsen(explained ? 'flagged' : 'silent_mismatch');
    } else if (explained) {
      notes.push(`${r.name}: ${r.error ?? r.check?.flags.map((f) => f.code).join(', ')}`);
      worsen('flagged');
    }
  }
  for (const name of Object.keys(expected.files)) {
    if (!results.some((r) => r.name === name)) { notes.push(`${name}: expected but not read`); worsen('silent_mismatch'); }
  }
  return { verdict, notes };
}
