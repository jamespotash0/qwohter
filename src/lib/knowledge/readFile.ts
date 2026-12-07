/** Reads a file into searchable pages, in the browser. Pages without text go to `transcribe`. */

import type { PDFDocumentProxy } from 'pdfjs-dist';

export interface Page { page: number; label: string | null; text: string }
/** `problem` says what couldn't be read; the pages that could are still there. */
export interface ReadResult { pages: Page[]; problem: string | null }
type Transcribe = (jpegBase64: string) => Promise<string>;

export const MAX_PAGES = 500;
// A scan often carries a stamped page number, and nothing else, as text.
const MIN_TEXT = 20;

// Postgres refuses NUL and half of a surrogate pair.
// eslint-disable-next-line no-control-regex
const clean = (text: string) => text.replace(/\u0000|[\uD800-\uDFFF]/gu, '').trim();
const one = (text: string): ReadResult => ({ pages: [{ page: 1, label: null, text: clean(text) }], problem: null });

/** null: not a type we read. `first` stops a PDF early, when only its opening pages are wanted. */
export async function readPages(file: File, transcribe: Transcribe, first = MAX_PAGES): Promise<ReadResult | null> {
  switch (file.name.split('.').pop()?.toLowerCase()) {
    case 'pdf': return readPdf(file, transcribe, first);
    case 'docx': {
      const { default: mammoth } = await import('mammoth');
      return one((await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value);
    }
    case 'xlsx': case 'xls': {
      const XLSX = await import('xlsx');
      const book = XLSX.read(await file.arrayBuffer());
      const pages = book.SheetNames.map((label, i) => ({ page: i + 1, label: clean(label), text: clean(XLSX.utils.sheet_to_csv(book.Sheets[label]!, { blankrows: false })) }));
      return { pages: pages.filter((p) => p.text), problem: null };
    }
    case 'csv': case 'txt': case 'md': return one(await file.text());
    case 'png': case 'jpg': case 'jpeg': case 'webp': case 'gif': {
      const { imageJpeg } = await import('./pdf');
      return one(await transcribe(await imageJpeg(file)));
    }
    default: return null;
  }
}

async function readPdf(file: File, transcribe: Transcribe, first: number): Promise<ReadResult> {
  const { openPdf, pageJpeg } = await import('./pdf');
  const pdf = await openPdf(new Uint8Array(await file.arrayBuffer()));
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
          text = clean(await transcribe(await pageJpeg(page))) || text;
        } catch (e) {
          missed++;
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
