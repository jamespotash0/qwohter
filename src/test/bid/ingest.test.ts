import { describe, it, expect, vi } from 'vitest';
import { ingestFile, type IngestDeps } from '@shared/bid/ingest.ts';

const usage = { input_tokens: 10, output_tokens: 5 };
const cls = (kind: string) => ({ text: JSON.stringify({ kind, confidence: 0.9, manufacturer: 'Acme', note: '' }), usage });
const line = { manufacturer: null, partNumber: 'M1', description: 'Wall', options: [], tag: null, quantity: 2, unit: 'ea', listUnit: null, discountPct: null, netUnit: '10.00', netExt: '20.00', category: 'product', confidence: 0.9, page: 1, quote: 'M1' };
const ext = { text: JSON.stringify({ manufacturer: null, quoteNumber: null, quoteDate: null, projectName: null, lines: [line], totals: { subtotal: '20.00', freight: null, tax: null, total: '20.00', lineCount: 1 } }), usage };
const bad = { text: 'nope', usage };

const mk = (replies: { text: string; usage: typeof usage }[], over: Partial<IngestDeps> = {}) => {
  const callModel = vi.fn(async () => replies.shift()!);
  const deps: IngestDeps = {
    callModel, readSheet: () => [], docxText: async () => '', unzip: () => [], base64: () => 'AAA', ...over,
  };
  return { deps, callModel };
};
const bytes = (s = '') => new TextEncoder().encode(s);
const SIF = 'PN=M1\nPD=Wall\nQT=2\nP1=10.00\n';

describe('ingestFile', () => {
  it('classifies then extracts a quote PDF', async () => {
    const { deps } = mk([cls('quote'), ext]);
    const r = await ingestFile({ name: 'q.pdf', bytes: bytes() }, deps);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kind: 'quote', parser: 'ai', error: null });
    expect(r[0].check?.ok).toBe(true);
    expect(r[0].usage).toHaveLength(2);
    expect(r[0].usage[1].costUsd).toBeGreaterThan(0);
  });
  it('does not extract a drawing', async () => {
    const { deps, callModel } = mk([cls('drawing')]);
    const [r] = await ingestFile({ name: 'p.pdf', bytes: bytes() }, deps);
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(r.extraction).toBeNull();
  });
  it('retries an invalid extraction once', async () => {
    const { deps, callModel } = mk([cls('quote'), bad, ext]);
    const [r] = await ingestFile({ name: 'q.pdf', bytes: bytes() }, deps);
    expect(callModel).toHaveBeenCalledTimes(3);
    expect(r.error).toBeNull();
    expect(r.extraction?.lines).toHaveLength(1);
  });
  it('retries an invalid classification, then gives up with an error', async () => {
    const { deps, callModel } = mk([bad, bad]);
    const [r] = await ingestFile({ name: 'q.pdf', bytes: bytes() }, deps);
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(r.error).toBeTruthy();
  });
  it('skips zip junk and recurses', async () => {
    const entries = [
      { name: 'a.sif', bytes: bytes(SIF) }, { name: '__MACOSX/._a.sif', bytes: bytes('x') },
      { name: '.DS_Store', bytes: bytes() }, { name: 'dir/', bytes: bytes() }, { name: 'plans.pdf', bytes: bytes() },
    ];
    const { deps } = mk([cls('drawing')], { unzip: () => entries });
    const r = await ingestFile({ name: 'all.zip', bytes: bytes() }, deps);
    expect(r.map((x) => x.name)).toEqual(['a.sif', 'plans.pdf']);
  });
  it('isolates a throwing zip entry', async () => {
    const { deps } = mk([], { unzip: () => [{ name: 'x.docx', bytes: bytes() }, { name: 'a.sif', bytes: bytes(SIF) }], docxText: async () => { throw new Error('bad docx'); } });
    const r = await ingestFile({ name: 'z.zip', bytes: bytes() }, deps);
    expect(r[0].error).toBe('bad docx');
    expect(r[1].parser).toBe('sif');
  });
  it('keeps usage and sets error when extract throws', async () => {
    const replies = [cls('quote')];
    const { deps } = mk([], { callModel: async () => { const r = replies.shift(); if (!r) throw new Error('network down'); return r; } });
    const r = await ingestFile({ name: 'q.pdf', bytes: bytes() }, deps);
    expect(r).toHaveLength(1);
    expect(r[0].error).toBe('network down');
    expect(r[0].usage).toHaveLength(1);
    expect(r[0]?.kind).toBe('quote');
  });
  it('reads a SIF without the model; no totals flag', async () => {
    const { deps, callModel } = mk([]);
    const [r] = await ingestFile({ name: 'a.SIF', bytes: bytes(SIF) }, deps);
    expect(callModel).not.toHaveBeenCalled();
    expect(r).toMatchObject({ kind: 'quote', parser: 'sif' });
    expect(r.extraction?.lines).toHaveLength(1);
    expect(r.check?.flags.map((f) => f.code)).toContain('no_totals');
  });
  it('treats an unknown extension as other', async () => {
    const { deps, callModel } = mk([]);
    const [r] = await ingestFile({ name: 'x.heic', bytes: bytes() }, deps);
    expect(callModel).not.toHaveBeenCalled();
    expect(r).toMatchObject({ kind: 'other', parser: 'none', extraction: null });
  });
  it('parses a quote spreadsheet by header, no extract call', async () => {
    const rows = [['Manufacturer', 'Description', 'Qty', 'Unit Cost'], ['Acme', 'Wall', '2', '10.00']];
    const { deps, callModel } = mk([cls('quote')], { readSheet: () => rows });
    const [r] = await ingestFile({ name: 'q.xlsx', bytes: bytes() }, deps);
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ parser: 'sheet', error: null });
    expect(r.extraction?.lines[0].netUnitCents).toBe(1000);
  });
  it('asks for a mapping when columns cannot be identified', async () => {
    const { deps } = mk([cls('quote')], { readSheet: () => [['12', '34'], ['56', '78']] });
    const [r] = await ingestFile({ name: 'q.xlsx', bytes: bytes() }, deps);
    expect(r).toMatchObject({ kind: 'quote', parser: 'sheet', extraction: null });
    expect(r.error).toMatch(/Map the columns/);
    expect(r.mapping).toEqual({});
  });
});
