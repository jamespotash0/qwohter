// The signature line of a quote's PDF: where it is, how it looks before signing, and the signature on it.
// printDocument writes that block itself, so its text and font are known and only its own blanks are touched.
import type { DetectedPosition } from './pdf.ts';

/** printedName is missing when its rule wasn't found; signing then goes ahead without it. */
export interface QuotePositions { signature: DetectedPosition; date: DetectedPosition; printedName?: DetectedPosition }
type Blank = Omit<DetectedPosition, 'pageIndex'>;

const LINE = /^Signature(.{0,40}?)_{30} Date(.{0,40}?)_{12}$/;
// Open Sans widths in ems. Other characters count as 0.55; the real width of the line then corrects the sum.
const UNDERSCORE = 0.438;
const EMS: Record<string, number> = { S: 0.548, i: 0.253, g: 0.547, n: 0.618, a: 0.556, t: 0.353, u: 0.618, r: 0.408, e: 0.561, D: 0.729, ':': 0.263, ' ': 0.26 };
const ems = (text: string) => [...text].reduce((sum, c) => sum + (EMS[c] ?? 0.55), 0);

export function quoteBlanks(text: string, item: { x: number; y: number; width: number; size: number }): { signature: Blank; date: Blank } | null {
  const m = text.match(LINE);
  if (!m) return null;
  const { x, y, width, size } = item;
  const under = UNDERSCORE * size;
  const before = ems(`Signature${m[1]}`), between = ems(` Date${m[2]}`);
  const words = width - 42 * under;
  return {
    signature: { x: x + (words * before) / (before + between), y, width: 30 * under, height: size },
    date: { x: x + width - 12 * under, y, width: 12 * under, height: size },
  };
}

// pdf.js and pdf-lib come from the caller, so the tests can run this under Node.
// deno-lint-ignore no-explicit-any
type Lib = any;

interface Run { str?: string; width: number; height: number; transform: number[] }

/** The rule after "Printed name:" right under our signature line. The closing text can have its own, but only above ours. */
function printedName(items: Run[], line: Run): Blank | null {
  const [x, y] = [line.transform[4]!, line.transform[5]!];
  const labels = items.filter((i) => i.str?.trim() === 'Printed name:' && Math.abs(i.transform[4]! - x) < 1 && y - i.transform[5]! > 10 && y - i.transform[5]! < 60);
  if (labels.length !== 1) return null;
  const size = line.height, label = labels[0]!;
  // The label's space isn't in its measured width; the rule is 18 ems (see signatureBlock in print.ts).
  return { x: x + label.width + (label.str!.endsWith(' ') ? 0 : EMS[' ']! * size), y: label.transform[5]!, width: 18 * size, height: size };
}

/** The one place to sign. None, or a second line that reads like one, means the document is wrong: null. */
export async function findQuoteBlanks(pdfjs: Lib, pdfBytes: Uint8Array): Promise<QuotePositions | null> {
  // A copy: outside the edge runtime pdf.js empties the buffer it is given.
  const pdf = await pdfjs.getDocument({ data: pdfBytes.slice(), useSystemFonts: true }).promise;
  const found: (QuotePositions | null)[] = [];
  try {
    for (let pageIndex = 0; pageIndex < pdf.numPages; pageIndex++) {
      const { items } = await (await pdf.getPage(pageIndex + 1)).getTextContent();
      for (const i of items) {
        if (!i.str?.includes('Signature') || !i.str.includes('____')) continue;
        const b = quoteBlanks(i.str.trim(), { x: i.transform[4], y: i.transform[5], width: i.width, size: i.height });
        const name = b && printedName(items, i);
        found.push(b && { signature: { pageIndex, ...b.signature }, date: { pageIndex, ...b.date }, ...(name && { printedName: { pageIndex, ...name } }) });
      }
    }
  } finally {
    await pdf.destroy();
  }
  return found.length === 1 ? found[0]! : null;
}

/** An empty blank on its rule. The box stays inside the line's own height, so nothing above or below is covered. */
function clear(page: Lib, at: DetectedPosition, { rgb }: Lib) {
  page.drawRectangle({ x: at.x, y: at.y - 2.5, width: at.width, height: at.height + 1.5, color: rgb(1, 1, 1) });
  page.drawLine({ start: { x: at.x, y: at.y - 1.5 }, end: { x: at.x + at.width, y: at.y - 1.5 }, thickness: 0.5, color: rgb(0, 0, 0) });
}

export async function prepareQuotePdf(lib: Lib, pdfBytes: Uint8Array, at: QuotePositions): Promise<Uint8Array> {
  const doc = await lib.PDFDocument.load(pdfBytes);
  const page = doc.getPage(at.signature.pageIndex);
  const font = await doc.embedFont(lib.StandardFonts.Helvetica);
  for (const [blank, hint] of [[at.signature, 'Sign here'], [at.date, 'Date']] as const) {
    clear(page, blank, lib);
    page.drawText(hint, { x: blank.x + 4, y: blank.y + 1, size: 8, font, color: lib.rgb(0.6, 0.6, 0.6) });
  }
  return new Uint8Array(await doc.save());
}

const MAX_PNG_CHARS = 2_000_000;
const MAX_PIXELS = 2_000_000;

/**
 * The signature image from the public page, or null. Read all the way through here, because pdf-lib's own reader never
 * returns on a cut-off file, and a small file can unpack to gigabytes.
 */
export async function signaturePng(data: unknown): Promise<Uint8Array | null> {
  if (typeof data !== 'string' || data.length > MAX_PNG_CHARS) return null;
  let b: Uint8Array;
  try { b = Uint8Array.from(atob(data.replace(/^data:image\/png;base64,/, '')), (c) => c.charCodeAt(0)); } catch { return null; }
  if (b.length < 33 || [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].some((x, i) => b[i] !== x)) return null;
  const view = new DataView(b.buffer);
  const type = (at: number) => String.fromCharCode(...b.subarray(at + 4, at + 8));
  const w = view.getUint32(16), h = view.getUint32(20);
  const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[b[25]!];
  // What a canvas writes: 8 bits a channel, no palette, not interlaced.
  if (type(8) !== 'IHDR' || !w || !h || w * h > MAX_PIXELS || b[24] !== 8 || !channels || b[28] !== 0) return null;
  const idat: Uint8Array[] = [];
  let at = 8;
  while (at + 12 <= b.length && type(at) !== 'IEND') {
    const end = at + 12 + view.getUint32(at);
    if (end > b.length) return null;
    if (type(at) === 'IDAT') idat.push(b.subarray(at + 8, end - 4));
    at = end;
  }
  if (at + 12 > b.length) return null;
  return (await unpacksTo(idat, (w * channels + 1) * h)) ? b : null;
}

/** Whether the parts inflate to exactly `size` bytes; stops as soon as they pass it. */
async function unpacksTo(parts: Uint8Array[], size: number): Promise<boolean> {
  const inflate = new DecompressionStream('deflate');
  const writer = inflate.writable.getWriter();
  const fed = (async () => { for (const p of parts) await writer.write(p as BufferSource); await writer.close(); })().catch(() => {});
  const reader = inflate.readable.getReader();
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > size) { await reader.cancel(); return false; }
    }
    await fed;
    return total === size;
  } catch {
    return false;
  }
}

/** The standard PDF fonts throw on letters outside Latin-1, which would stop someone from signing over their own name. */
export function pdfText(text: string, max: number): string {
  return [...text.normalize('NFC')].map((c) => (/[\x20-\x7e\xa0-\xff]/.test(c) ? c : /\s/.test(c) ? ' '
    : c.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7e]/gu, '?'))).join('').slice(0, max);
}

/** The signer's own day: an evening in New York is already tomorrow in UTC. */
export function signedDate(at: Date, timeZone: unknown): string {
  const read = (zone: string) => at.toLocaleDateString('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
  try { return read(typeof timeZone === 'string' && timeZone ? timeZone : 'UTC'); } catch { return read('UTC'); }
}

/** The name at the largest size from 10 down to 6 that fits, or null: a cut or misspelled name is worse on a contract than none. */
export function fitName(font: Lib, name: string, width: number): { text: string; size: number } | null {
  const text = name.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!text || /\p{C}/u.test(text)) return null;
  try {
    for (let size = 10; size >= 6; size -= 0.5) if (font.widthOfTextAtSize(text, size) <= width - 4) return { text, size };
  } catch { /* the font lacks a letter */ }
  return null;
}

export async function signQuotePdf(
  lib: Lib, pdfBytes: Uint8Array, at: QuotePositions, png: Uint8Array, signer: { name: string; signedAt: Date; timeZone: unknown; ip: string },
): Promise<Uint8Array> {
  const doc = await lib.PDFDocument.load(pdfBytes);
  const page = doc.getPage(at.signature.pageIndex);
  const font = await doc.embedFont(lib.StandardFonts.Helvetica);
  const image = await doc.embedPng(png);
  clear(page, at.signature, lib);
  clear(page, at.date, lib);
  page.drawText(signedDate(signer.signedAt, signer.timeZone), { x: at.date.x + 2, y: at.date.y + 1, size: 9, font, color: lib.rgb(0, 0, 0) });
  const record = `Signed electronically by ${pdfText(signer.name, 80)} | ${signer.signedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC | ${pdfText(signer.ip, 45)}`;
  page.drawText(record, { x: at.signature.x, y: at.signature.y - 9, size: 5, font, color: lib.rgb(0.45, 0.45, 0.45) });
  try {
    const fitted = at.printedName && fitName(font, signer.name, at.printedName.width);
    if (fitted) doc.getPage(at.printedName!.pageIndex).drawText(fitted.text, { x: at.printedName!.x + 2, y: at.printedName!.y + 2, size: fitted.size, font, color: lib.rgb(0, 0, 0) });
  } catch (e) {
    console.error('[signing] name not printed', e);
  }
  // The drawing pad's image has a white background; Multiply lets the words behind it show through.
  const { width, height } = image.scaleToFit(at.signature.width - 4, 32);
  page.drawImage(image, { x: at.signature.x + 2, y: at.signature.y - 6, width, height, blendMode: lib.BlendMode.Multiply });
  return new Uint8Array(await doc.save());
}
