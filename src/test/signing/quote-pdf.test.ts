import * as pdfLib from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { findQuoteBlanks, pdfText, prepareQuotePdf, quoteBlanks, signaturePng, signedDate, signQuotePdf } from '@shared/signing/quote-pdf.ts';

const line = (a = ': ', b = ': ') => `Signature${a}${'_'.repeat(30)} Date${b}${'_'.repeat(12)}`;
// Measured in a PDF from the renderer: 10pt Open Sans at x 43.5.
const item = { x: 43.5, y: 662.25, width: 263.457, size: 9.9975 };

describe('quoteBlanks', () => {
  it('finds both blanks to within half a point', () => {
    const p = quoteBlanks(line(), item)!;
    expect(p.signature.x).toBeCloseTo(43.5 + 49.85, 0);
    expect(p.signature.width).toBeCloseTo(131.4, 0);
    expect(p.date.x + p.date.width).toBeCloseTo(43.5 + 263.457, 3);
    expect(p.date.width).toBeCloseTo(52.5, 0);
    expect(p.signature.y).toBe(662.25);
  });

  it('keeps clear of longer labels', () => {
    const p = quoteBlanks(line(' (print) : ', ' signed: '), { ...item, width: 330.144 })!;
    expect(p.signature.x).toBeGreaterThan(43.5 + 75);
    expect(p.signature.x + p.signature.width).toBeLessThan(p.date.x - 40);
  });

  it('ignores anything but the normalized line', () => {
    for (const t of ['Signature: ________', `Dealer ${line()}`, `${line()} extra`, 'Signature', `Signature: ${'_'.repeat(31)}`]) expect(quoteBlanks(t, item)).toBeNull();
  });
});

describe('signaturePng', () => {
  const png = (w: number, h: number) => {
    const b = new Uint8Array(33);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    new DataView(b.buffer).setUint32(16, w);
    new DataView(b.buffer).setUint32(20, h);
    return btoa(String.fromCharCode(...b));
  };
  it('takes a PNG with or without its data: prefix', () => {
    expect(signaturePng(png(360, 120))).toHaveLength(33);
    expect(signaturePng(`data:image/png;base64,${png(360, 120)}`)).toHaveLength(33);
  });
  it('refuses other files, junk and images that unpack to gigabytes', () => {
    for (const v of [btoa('hello there, not an image at all....'), 'data:image/svg+xml;base64,AAAA', '%%%', '', null, 7, png(30000, 30000), png(0, 10), 'A'.repeat(3_000_000)]) expect(signaturePng(v)).toBeNull();
  });
});

describe('pdfText', () => {
  it('keeps what the standard fonts can write and never throws on the rest', () => {
    expect(pdfText('Zoë Núñez', 50)).toBe('Zoë Núñez');
    expect(pdfText('李 Wei\nŁ', 50)).toBe('? Wei ?');
    expect(pdfText('Nguyễn', 50)).toBe('Nguyen');
    expect(pdfText('a'.repeat(90), 80)).toHaveLength(80);
  });
});

describe('signedDate', () => {
  it("uses the signer's own calendar day, and UTC when their zone is missing or made up", () => {
    const at = new Date('2026-12-07T03:30:00Z');
    expect(signedDate(at, 'America/New_York')).toBe('12/06/2026');
    for (const tz of [undefined, 'Mars/Base', 5, '']) expect(signedDate(at, tz)).toBe('12/07/2026');
  });
});

describe('findQuoteBlanks', () => {
  // Stands in for pdf.js: pages of text runs.
  const pdfjs = (pages: string[][]) => ({
    getDocument: () => ({ promise: Promise.resolve({
      numPages: pages.length, destroy: async () => {},
      getPage: async (n: number) => ({ getTextContent: async () => ({ items: pages[n - 1]!.map((str) => ({ str, width: 263.457, height: 10, transform: [10, 0, 0, 10, 43.5, 300] })) }) }),
    }) }),
  });
  const find = (...pages: string[][]) => findQuoteBlanks(pdfjs(pages), new Uint8Array(1));

  it('finds the line on its own page', async () => {
    expect(await find(['Walls'], ['Terms', line(), 'Name: Jane'])).toMatchObject({ signature: { pageIndex: 1 }, date: { pageIndex: 1 } });
  });
  it('refuses none, two, or a second line that only looks like one', async () => {
    expect(await find(['Walls'])).toBeNull();
    expect(await find([line()], [line()])).toBeNull();
    expect(await find(['Signature: ________'], [line()])).toBeNull();
    expect(await find(['Signature: ________'])).toBeNull();
  });
});

describe('stamping', () => {
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  it('prepares and signs a page without touching the others, whatever the name', async () => {
    const doc = await pdfLib.PDFDocument.create();
    for (let i = 0; i < 3; i++) doc.addPage([612, 792]).drawText(`Page ${i}`, { x: 50, y: 700 });
    const b = quoteBlanks(line(), item)!;
    const at = { signature: { pageIndex: 1, ...b.signature }, date: { pageIndex: 1, ...b.date } };
    const unsigned = await prepareQuotePdf(pdfLib, await doc.save(), at);
    const signed = await signQuotePdf(pdfLib, unsigned, at, signaturePng(PNG)!, { name: '李 Łukasz', signedAt: new Date(), timeZone: 'America/New_York', ip: '::1' });
    const streams = (d: pdfLib.PDFDocument) => d.getPages().map((p) => (p.node.Contents() as pdfLib.PDFArray).size?.() ?? 1);
    const [before, after] = [streams(await pdfLib.PDFDocument.load(unsigned)), streams(await pdfLib.PDFDocument.load(signed))];
    expect(after[1]).toBeGreaterThan(before[1]!);
    expect([after[0], after[2]]).toEqual([before[0], before[2]]);
  });
});
