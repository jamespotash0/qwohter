// Runs every case folder in fixtures/quotes/ through ingest and scores it against expected.json.
import Anthropic from '@anthropic-ai/sdk';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ingestFile } from '@shared/bid/ingest.ts';
import type { IngestResult } from '@shared/bid/ingest.ts';
import { nodeDeps } from './bench/deps.ts';
import { scoreCase } from './bench/score.ts';
import type { Expected } from './bench/score.ts';

const root = 'fixtures/quotes';
const only = process.argv[2];
// The client builds without a key; only a model call needs one, so SIF-only runs work keyless.
const deps = nodeDeps(new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY ?? 'unset' }));
if (!existsSync(root)) { console.error(`${root} not found`); process.exit(1); }
const cases = readdirSync(root).filter((d) => statSync(join(root, d)).isDirectory() && (!only || d === only));
if (!cases.length) { console.error(`no case matches${only ? ` "${only}"` : ''}`); process.exit(1); }
const sum = (r: IngestResult) => r.extraction!.lines.reduce((s, l) => s + l.netExtCents, 0);

const rows: string[][] = [['case', 'file', 'kind', 'lines', 'sum', 'stated subtotal', 'verdict', 'cost', 'secs']];
let silent = 0;
for (const c of cases) {
  const dir = join(root, c);
  const results: IngestResult[] = [];
  const secs: Record<string, number> = {};
  for (const f of readdirSync(dir).filter((n) => !n.startsWith('.') && !n.startsWith('expected') && statSync(join(dir, n)).isFile())) {
    const t = Date.now();
    const out = await ingestFile({ name: f, bytes: new Uint8Array(readFileSync(join(dir, f))) }, deps);
    for (const r of out) secs[r.name] = (Date.now() - t) / 1000;
    results.push(...out);
  }
  const expPath = join(dir, 'expected.json');
  const expected: Expected | null = existsSync(expPath) ? JSON.parse(readFileSync(expPath, 'utf8')) : null;
  const { verdict, notes } = scoreCase(results, expected);
  if (verdict === 'silent_mismatch') silent++;
  if (!expected) {
    const files: Expected['files'] = {};
    for (const r of results) files[r.name] = { kind: r.kind, ...(r.extraction ? { subtotalCents: sum(r), lineCount: r.extraction.lines.length } : {}) };
    writeFileSync(join(dir, 'expected.draft.json'), JSON.stringify({ files }, null, 2));
  }
  for (const r of results) {
    const cost = r.usage.reduce((s, u) => s + u.costUsd, 0);
    rows.push([c, r.name, r.kind, String(r.extraction?.lines.length ?? '-'), r.extraction ? String(sum(r)) : '-',
      String(r.extraction?.totals.subtotalCents ?? '-'), verdict, `$${cost.toFixed(3)}`, (secs[r.name] ?? 0).toFixed(1)]);
  }
  for (const n of notes) rows.push(['', `  ${n}`, '', '', '', '', '', '', '']);
}

console.log(rows.map((r) => r.join(' | ')).join('\n'));
writeFileSync(join(root, 'REPORT.md'), `# Quote bench\n\n${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}\n`);
process.exit(silent ? 1 : 0);
