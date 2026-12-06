import { describe, it, expect } from 'vitest';
import { classifyCall, extractCall, parseClassification, parseExtraction, retryCall, EXTRACT_SCHEMA } from '@shared/bid/extract.ts';

const line = (o: Record<string, unknown> = {}) => ({
  manufacturer: null, partNumber: 'M900', description: 'Wall', options: ['Vinyl'], tag: null, quantity: 14, unit: 'ea',
  listUnit: null, discountPct: null, netUnit: '2,010.00', netExt: '28,140.00', category: 'product', confidence: 0.9, page: 2, quote: 'M900 14 2,010.00', ...o,
});
const doc = (lines: unknown[]) => JSON.stringify({
  manufacturer: 'Acme', quoteNumber: null, quoteDate: null, projectName: null, lines,
  totals: { subtotal: '28,140.00', freight: null, tax: null, total: '$28,140.00', lineCount: 1 },
});

describe('parseExtraction', () => {
  it('converts dollars to cents and maps source', () => {
    const r = parseExtraction(doc([line()])) as any;
    expect(r.lines[0].netUnitCents).toBe(201000);
    expect(r.lines[0].netExtCents).toBe(2814000);
    expect(r.lines[0].source).toEqual({ page: 2, quote: 'M900 14 2,010.00' });
    expect(r.totals.totalCents).toBe(2814000);
  });
  it('refiles a charge the model called product', () => {
    const r = parseExtraction(doc([line(), line({ partNumber: null, description: 'Freight', netUnit: '100.00', netExt: '100.00', quantity: 1 })])) as any;
    expect(r.lines.map((l: any) => l.category)).toEqual(['product', 'freight']);
  });
  it('rejects an unparseable amount', () => {
    expect(parseExtraction(doc([line({ netExt: 'TBD' })]))).toEqual({ error: 'Line 1: "TBD" is not an amount.' });
  });
  it('rejects non-finite quantity and bad confidence, naming the line', () => {
    for (const bad of [{ quantity: null }, { quantity: 'NaN' }, { confidence: 'high' }, { confidence: 1.5 }, { confidence: -0.1 }]) {
      const r = parseExtraction(doc([line(), line(bad)])) as { error: string };
      expect(r.error).toMatch(/^Line 2:/);
    }
  });
  it('reads included and no-charge prices as zero', () => {
    for (const w of ['Included', ' incl ', 'Incl.', 'N/C', 'nc', 'No charge']) {
      const r = parseExtraction(doc([line({ netUnit: w, netExt: w })])) as any;
      expect(r.lines?.[0].netUnitCents, w).toBe(0);
      expect(r.lines[0].netExtCents).toBe(0);
    }
  });
  it('rejects non-JSON', () => {
    expect('error' in (parseExtraction('nope') as object)).toBe(true);
  });
});

describe('calls', () => {
  it('extractCall sends the pdf and schema', () => {
    const c = extractCall({ name: 'q.pdf', pdfBase64: 'AAA' }, {});
    expect(c.model).toBe('claude-sonnet-5-5');
    expect((c.messages[0].content as any[])[0]).toEqual({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'AAA' } });
    expect(c.jsonSchema).toBe(EXTRACT_SCHEMA);
  });
  it('extractCall adds image blocks and hints', () => {
    const c = extractCall({ name: 'q.png', image: { base64: 'B', mediaType: 'image/png' } }, { manufacturerNotes: 'N1', packHints: ['H1'] });
    expect((c.messages[0].content as any[])[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'B' } });
    expect(c.system[0].text).toContain('N1');
    expect(c.system[0].text).toContain('H1');
  });
  it('classifyCall caps text at 4000 characters', () => {
    const c = classifyCall({ name: 'a.md', text: 'z'.repeat(9000) });
    const sent = (c.messages[0].content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
    expect(sent.split('z').length - 1).toBe(4000);
  });
  it('retryCall appends the reply and error', () => {
    const c = retryCall(extractCall({ name: 'a', text: 't' }, {}), 'BAD', 'oops');
    const last = (c.messages[0].content as any[]).at(-1).text;
    expect(last).toContain('BAD');
    expect(last).toContain('oops');
  });
});

describe('parseClassification', () => {
  it('parses and rejects', () => {
    expect(parseClassification('{"kind":"quote","confidence":0.9,"manufacturer":"Acme","note":""}')).toEqual({ kind: 'quote', confidence: 0.9, manufacturer: 'Acme' });
    expect('error' in (parseClassification('{"kind":"x","confidence":0.9}') as object)).toBe(true);
  });
});
