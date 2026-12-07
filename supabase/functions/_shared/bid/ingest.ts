// Routes one uploaded file (or each file in a zip) to a parser or the model, then checks totals.
import type { ModelCall, ModelReply } from '../proposal-engine/types.ts';
import { costUsd } from '../proposal-engine/generate.ts';
import type { ColumnMapping } from '../sif/columns.ts';
import { parseSpecFile } from '../sif/parse.ts';
import { checkExtraction } from './check.ts';
import type { FileInput, FileKind } from './extract.ts';
import { classifyCall, extractCall, parseClassification, parseExtraction, retryCall } from './extract.ts';
import { sheetToDrafts, sifToDrafts } from './sheet.ts';
import type { CheckResult, Extraction, LineDraft } from './types.ts';

export interface IngestDeps {
  callModel(call: ModelCall): Promise<ModelReply>;
  readSheet(bytes: Uint8Array): string[][];
  docxText(bytes: Uint8Array): Promise<string>;
  unzip(bytes: Uint8Array): { name: string; bytes: Uint8Array }[];
  base64(bytes: Uint8Array): string;
}
export interface Usage { call: 'classify' | 'extract' | 'map' | 'chat' | 'ask' | 'setup' | 'knowledge_write'; model: string; inputTokens: number; outputTokens: number; costUsd: number }
export interface IngestResult {
  name: string; kind: FileKind; parser: 'sif' | 'sheet' | 'ai' | 'none';
  extraction: Extraction | null; check: CheckResult | null; mapping?: ColumnMapping; error: string | null; usage: Usage[];
}
type Hints = { manufacturerNotes?: string; packHints?: string[]; savedMapping?: ColumnMapping };

const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const NO_TOTALS = { subtotalCents: null, freightCents: null, taxCents: null, totalCents: null, lineCount: null };

const extOf = (name: string) => name.toLowerCase().split('.').pop() ?? '';
const decode = (b: Uint8Array) => new TextDecoder().decode(b);

// Call, and on an invalid reply retry once with the error fed back.
async function callParsed<T>(
  deps: IngestDeps, call: ModelCall, kind: Usage['call'], usage: Usage[], parse: (text: string) => T | { error: string },
): Promise<T | { error: string }> {
  let current = call;
  let result: T | { error: string } = { error: 'No reply.' };
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await deps.callModel(current);
    usage.push({ call: kind, model: current.model, inputTokens: reply.usage.input_tokens, outputTokens: reply.usage.output_tokens, costUsd: costUsd(current.model, reply.usage) });
    result = parse(reply.text);
    if (!(result && typeof result === 'object' && 'error' in result)) return result;
    current = retryCall(call, reply.text, (result as { error: string }).error);
  }
  return result;
}

function finish(r: Omit<IngestResult, 'check' | 'error'> & { error?: string | null }): IngestResult {
  return { ...r, check: r.extraction ? checkExtraction(r.extraction) : null, error: r.error ?? null };
}

const fromDrafts = (lines: LineDraft[], manufacturer: string | null): Extraction => ({
  manufacturer, quoteNumber: null, quoteDate: null, projectName: null, lines, totals: { ...NO_TOTALS },
});

// Never throws: a failure keeps the usage of calls already made, since every AI call is billed.
// A throw after classifying keeps the kind, so a quote that failed to extract still reads as a quote.
async function ingestOne(file: { name: string; bytes: Uint8Array }, deps: IngestDeps, hints: Hints): Promise<IngestResult[]> {
  const usage: Usage[] = [];
  const seen: { kind: FileKind } = { kind: 'other' };
  try {
    return await run(file, deps, hints, usage, seen);
  } catch (e) {
    return [finish({ name: file.name, usage, extraction: null, parser: 'none', kind: seen.kind, error: e instanceof Error ? e.message : 'Could not read this file.' })];
  }
}

async function run(file: { name: string; bytes: Uint8Array }, deps: IngestDeps, hints: Hints, usage: Usage[], seen: { kind: FileKind }): Promise<IngestResult[]> {
  const { name } = file;
  const ext = extOf(name);
  const base = { name, usage, extraction: null, parser: 'none' as const };

  if (ext === 'zip') {
    const out: IngestResult[] = [];
    for (const entry of deps.unzip(file.bytes)) {
      const leaf = entry.name.split('/').pop() ?? '';
      if (!leaf || entry.name.startsWith('__MACOSX/') || entry.name.includes('/__MACOSX/') || leaf.startsWith('.')) continue;
      out.push(...await ingestOne(entry, deps, hints));
    }
    return out;
  }

  if (ext === 'sif') {
    return [finish({ ...base, kind: 'quote', parser: 'sif', extraction: fromDrafts(sifToDrafts(decode(file.bytes)), null) })];
  }

  let input: FileInput | null = null;
  let rows: string[][] | null = null;
  if (ext === 'csv' || ext === 'txt') {
    const p = parseSpecFile(decode(file.bytes));
    if (p.rows.length) rows = p.hasHeaderRow ? [p.headers, ...p.rows] : p.rows;
  } else if (ext === 'xlsx' || ext === 'xls') {
    rows = deps.readSheet(file.bytes);
  } else if (ext === 'pdf') {
    input = { name, pdfBase64: deps.base64(file.bytes) };
  } else if (IMAGE_TYPES[ext]) {
    input = { name, image: { base64: deps.base64(file.bytes), mediaType: IMAGE_TYPES[ext] } };
  } else if (ext === 'docx') {
    input = { name, text: await deps.docxText(file.bytes) };
  }
  if (rows) input = { name, text: rows.slice(0, 20).map((r) => r.join('\t')).join('\n') };
  if (!input) return [finish({ ...base, kind: 'other' })];

  const cls = await callParsed(deps, classifyCall(input), 'classify', usage, parseClassification);
  if ('error' in cls) return [finish({ ...base, kind: 'other', error: cls.error })];
  seen.kind = cls.kind;
  const common = { ...base, kind: cls.kind };
  if (cls.kind !== 'quote') return [finish(common)];

  if (rows) {
    const s = sheetToDrafts(rows, hints.savedMapping);
    const result = { ...common, parser: 'sheet' as const, mapping: s.mapping };
    if ((!s.hasHeader && !hints.savedMapping) || s.missing.length) {
      return [finish({ ...result, error: "Couldn't tell which columns hold the description and prices. Map the columns to continue." })];
    }
    return [finish({ ...result, extraction: fromDrafts(s.drafts, cls.manufacturer) })];
  }

  // Retry covers parse errors; a rejected extraction keeps null so nothing unchecked is saved.
  const ex = await callParsed(deps, extractCall(input, hints), 'extract', usage, parseExtraction);
  if ('error' in ex) return [finish({ ...common, parser: 'ai', error: ex.error })];
  return [finish({ ...common, parser: 'ai', extraction: { ...ex, manufacturer: ex.manufacturer ?? cls.manufacturer } })];
}

export async function ingestFile(file: { name: string; bytes: Uint8Array }, deps: IngestDeps, hints: Hints = {}): Promise<IngestResult[]> {
  return ingestOne(file, deps, hints);
}
