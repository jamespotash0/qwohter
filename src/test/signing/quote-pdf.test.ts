import { deflateSync } from 'node:zlib';
import * as pdfLib from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { findQuoteBlanks, fitName, pdfText, prepareQuotePdf, quoteBlanks, signaturePng, signedDate, signQuotePdf } from '@shared/signing/quote-pdf.ts';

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
  const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');
  const png = (w: number, h: number, over: { colour?: number; pixels?: Uint8Array } = {}) => {
    const chunk = (type: string, data: Uint8Array) => {
      const head = Buffer.alloc(8);
      head.writeUInt32BE(data.length);
      head.write(type, 4, 'latin1');
      return Buffer.concat([head, data, Buffer.alloc(4)]);
    };
    const ihdr = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, over.colour ?? 2, 0, 0, 0]);
    ihdr.writeUInt32BE(w);
    ihdr.writeUInt32BE(h, 4);
    const pixels = over.pixels ?? deflateSync(Buffer.alloc(Math.min((w * 3 + 1) * h, 1e6)));
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))]);
  };
  it('takes a whole PNG with or without its data: prefix', async () => {
    const ok = png(36, 12);
    expect(await signaturePng(b64(ok))).toHaveLength(ok.length);
    expect(await signaturePng(`data:image/png;base64,${b64(ok)}`)).toHaveLength(ok.length);
  });
  it('refuses other files and junk', async () => {
    for (const v of [btoa('hello there, not an image at all....'), 'data:image/svg+xml;base64,AAAA', '%%%', '', null, 7, 'A'.repeat(3_000_000)]) expect(await signaturePng(v)).toBeNull();
  });
  it('refuses cut-off and corrupt files at every length, and images that unpack to more than they claim', async () => {
    const ok = png(36, 12);
    for (let n = 0; n < ok.length; n++) expect(await signaturePng(b64(ok.subarray(0, n)))).toBeNull();
    const squeezed = deflateSync(Buffer.alloc(37 * 12));
    for (const bad of [png(36, 12, { pixels: squeezed.subarray(0, -6) }), png(36, 12, { pixels: Buffer.from('not zlib') }), png(36, 12, { pixels: deflateSync(Buffer.alloc(5_000_000)) }),
      png(36, 12, { colour: 3 }), png(30000, 30000), png(0, 10)]) expect(await signaturePng(b64(bad))).toBeNull();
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
  it("finds the printed-name rule under the signature, never the closing text's own", async () => {
    const at = (str: string, y: number, x = 43.5, width = 65.84) => ({ str, width, height: 10, transform: [10, 0, 0, 10, x, y] });
    const name = async (...items: ReturnType<typeof at>[]) => {
      const page = { numPages: 1, destroy: async () => {}, getPage: async () => ({ getTextContent: async () => ({ items: [at(line(), 300, 43.5, 263.457), ...items] }) }) };
      return (await findQuoteBlanks({ getDocument: () => ({ promise: Promise.resolve(page) }) }, new Uint8Array(1)))!.printedName;
    };
    const ours = at('Printed name:', 273.75);
    expect(await name(ours)).toMatchObject({ pageIndex: 0, y: 273.75, width: 180 });
    expect((await name(ours))!.x).toBeCloseTo(111.9, 0);
    expect(await name(at('Printed name:', 357), ours)).toMatchObject({ y: 273.75 });
    for (const items of [[], [at('Printed name:', 357)], [at('Printed name:', 273.75, 200)], [at('Printed name:', 100)], [at('Printed name: Bob', 273.75)], [ours, at('Printed name:', 260)]]) expect(await name(...items)).toBeUndefined();
  });
  it('refuses none, two, or a second line that only looks like one', async () => {
    expect(await find(['Walls'])).toBeNull();
    expect(await find([line()], [line()])).toBeNull();
    expect(await find(['Signature: ________'], [line()])).toBeNull();
    expect(await find(['Signature: ________'])).toBeNull();
  });
});

describe('fitName', () => {
  it('shrinks a long name to the rule, and gives up rather than cut it or guess letters', async () => {
    const font = await (await pdfLib.PDFDocument.create()).embedFont(pdfLib.StandardFonts.Helvetica);
    expect(fitName(font, '  Jane \n Hartwell ', 180)).toEqual({ text: 'Jane Hartwell', size: 10 });
    expect(fitName(font, 'Zoë Núñez-O’Brien', 180)?.size).toBe(10);
    const long = fitName(font, 'Maximiliana Alexandrina Featherstonehaugh-Cholmondeley', 180)!;
    expect(long.size).toBeLessThan(10);
    expect(long.size).toBeGreaterThanOrEqual(6);
    expect(font.widthOfTextAtSize(long.text, long.size)).toBeLessThanOrEqual(176);
    for (const name of ['李 Wei', 'Nguyễn An', 'Łukasz', 'ש', '🙂', 'x'.repeat(200), ' ', 'a\u0007b']) expect(fitName(font, name, 180)).toBeNull();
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
    const signer = { name: '李 Łukasz', signedAt: new Date(), timeZone: 'America/New_York', ip: '::1' };
    const signed = await signQuotePdf(pdfLib, unsigned, at, (await signaturePng(PNG))!, signer);
    // A bad place for the name must not stop the signature.
    const odd = { ...at, printedName: { pageIndex: 9, x: NaN, y: 0, width: 180, height: 10 } };
    expect((await signQuotePdf(pdfLib, unsigned, odd, (await signaturePng(PNG))!, { ...signer, name: 'Jane' })).length).toBeGreaterThan(0);
    const streams = (d: pdfLib.PDFDocument) => d.getPages().map((p) => (p.node.Contents() as pdfLib.PDFArray).size?.() ?? 1);
    const [before, after] = [streams(await pdfLib.PDFDocument.load(unsigned)), streams(await pdfLib.PDFDocument.load(signed))];
    expect(after[1]).toBeGreaterThan(before[1]!);
    expect([after[0], after[2]]).toEqual([before[0], before[2]]);
  });
});
