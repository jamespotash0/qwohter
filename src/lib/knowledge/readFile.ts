/** Reads a file into searchable pages, in the browser. Pages without text go to `transcribe`. */

import type { PDFDocumentProxy } from 'pdfjs-dist';

export interface Page { page: number; label: string | null; text: string }
/** `problem` says what couldn't be read; the pages that could are still there. */
export interface ReadResult { pages: Page[]; problem: string | null }
type Transcribe = (jpegBase64: string, page: number) => Promise<string>;
interface Options {
  /** Stops a PDF early, when only its opening pages are wanted. */
  first?: number;
  /** Text already saved by page, so a scan is never transcribed twice. */
  saved?: Map<number, string>;
}
/** Thrown by `transcribe` to give up on the whole file instead of one page. */
export class StopReading extends Error {}

export const MAX_PAGES = 500;
// A scan often carries a stamped page number, and nothing else, as text.
const MIN_TEXT = 20;
// Search indexes the first 200,000 characters of a page.
const MAX_TEXT = 100_000;

// Postgres refuses NUL and half of a surrogate pair.
// eslint-disable-next-line no-control-regex
export const clean = (text: string) => text.replace(/\u0000|[\uD800-\uDFFF]/gu, '').trim();

/** Numbers the parts, splitting long ones at a line where there is one. */
function paged(parts: { label: string | null; text: string }[]): ReadResult {
  const pages: Page[] = [];
  for (const { label, text } of parts) {
    for (let rest = clean(text); rest;) {
      const line = rest.lastIndexOf('\n', MAX_TEXT);
      const end = rest.length <= MAX_TEXT ? rest.length : line > 0 ? line : MAX_TEXT;
      pages.push({ page: pages.length + 1, label, text: clean(rest.slice(0, end)) });
      rest = rest.slice(end).trim();
    }
  }
  return { pages, problem: null };
}
const one = (text: string) => paged([{ label: null, text }]);

/** null: not a type we read. */
export async function readPages(file: File, transcribe: Transcribe, options: Options = {}): Promise<ReadResult | null> {
  switch (file.name.split('.').pop()?.toLowerCase()) {
    case 'pdf': return readPdf(file, transcribe, options);
    case 'docx': {
      const { default: mammoth } = await import('mammoth');
      return one((await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value);
    }
    case 'xlsx': case 'xls': {
      const XLSX = await import('xlsx');
      const book = XLSX.read(await file.arrayBuffer());
      return paged(book.SheetNames.map((name) => ({ label: clean(name), text: XLSX.utils.sheet_to_csv(book.Sheets[name]!, { blankrows: false }) })));
    }
    case 'csv': case 'txt': case 'md': return one(decode(await file.arrayBuffer()));
    case 'png': case 'jpg': case 'jpeg': case 'webp': case 'gif': {
      const { imageJpeg } = await import('./pdf');
      return one(options.saved?.get(1) ?? await transcribe(await imageJpeg(file), 1));
    }
    default: return null;
  }
}

/** Excel on Windows saves CSVs as windows-1252, where ½ and ° aren't valid UTF-8. */
function decode(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

async function open(file: File): Promise<PDFDocumentProxy> {
  const { openPdf } = await import('./pdf');
  try {
    return await openPdf(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    const name = e instanceof Error ? e.name : '';
    if (name === 'PasswordException') throw new Error('This PDF is password-protected. Save a copy without the password and add that.');
    if (name === 'InvalidPDFException') throw new Error('This PDF is damaged. Try saving it again from the program that made it.');
    throw e;
  }
}

async function readPdf(file: File, transcribe: Transcribe, { first = MAX_PAGES, saved }: Options): Promise<ReadResult> {
  const pdf = await open(file);
  const { pageJpeg } = await import('./pdf');
  try {
    if (pdf.numPages > MAX_PAGES) throw new Error(`This file has ${pdf.numPages} pages. The limit is ${MAX_PAGES} pages, so split it and add the parts.`);
    const pages: Page[] = [];
    let missed = 0;
    let why = '';
    for (let n = 1; n <= Math.min(pdf.numPages, first); n++) {
      const page = await pdf.getPage(n);
      let text = await pageText(page);
      if (text.replace(/\s/g, '').length < MIN_TEXT) {
        try {
          // An older read may have saved the page number as if it were the page.
          const before = saved?.get(n);
          text = before && before !== text ? before : clean(await transcribe(await pageJpeg(page), n)) || text;
        } catch (e) {
          if (e instanceof StopReading) throw e;
          missed++;
          text = '';
          why = e instanceof Error ? e.message : '';
        }
      }
      if (text) pages.push({ page: n, label: null, text });
      page.cleanup();
    }
    const problem = missed ? `${missed} scanned page${missed === 1 ? '' : 's'} couldn't be read. ${why}`.trim() : null;
    return { pages, problem };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

async function pageText(page: Awaited<ReturnType<PDFDocumentProxy['getPage']>>): Promise<string> {
  let text = '';
  let y: number | null = null;
  for (const item of (await page.getTextContent()).items) {
    if (!('str' in item)) continue;
    // Text printed on another line isn't always marked as one, and would run into the last word.
    if (item.str.trim()) {
      if (y !== null && Math.abs(item.transform[5] - y) > 1 && !/\s$/.test(text)) text += '\n';
      y = item.transform[5];
    }
    text += item.str + (item.hasEOL ? '\n' : '');
  }
  return clean(text);
}
