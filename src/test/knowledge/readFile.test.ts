import { readFileSync } from 'fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { MAX_PAGES, readPages, StopReading } from '@/lib/knowledge/readFile';

// The real pdf.js, through the build that runs in Node; only drawing needs a browser.
const draw = vi.hoisted(() => ({ pdf: null as unknown, page: vi.fn(async () => 'PAGE_JPEG'), image: vi.fn(async () => 'IMAGE_JPEG') }));
vi.mock('@/lib/knowledge/pdf', () => ({
  openPdf: async (data: Uint8Array) => draw.pdf ?? (await import('pdfjs-dist/legacy/build/pdf.mjs')).getDocument({ data, verbosity: 0 }).promise,
  pageJpeg: draw.page,
  imageJpeg: draw.image,
}));

const file = (data: BlobPart, name: string, type = '') => {
  const f = new File([data], name, { type });
  // jsdom's File has no arrayBuffer or text.
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data as ArrayBuffer);
  Object.assign(f, { arrayBuffer: async () => bytes.slice().buffer, text: async () => new TextDecoder().decode(bytes) });
  return f;
};
const item = (str: string, y: number, hasEOL = false) => ({ str, hasEOL, transform: [1, 0, 0, 1, 0, y] });
const fakePdf = (pages: ReturnType<typeof item>[][]) => ({
  numPages: pages.length,
  getPage: async (n: number) => ({ getTextContent: async () => ({ items: pages[n - 1] }), cleanup() {} }),
  loadingTask: { destroy: async () => {} },
});
const never = vi.fn(async () => { throw new Error('should not transcribe'); });

beforeEach(() => { draw.pdf = null; });

describe('readPages', () => {
  it('reads a real spec book page by page', async () => {
    const got = await readPages(file(readFileSync('docs/reference/kwik_wall_2030-Sept-2022-1.pdf') as unknown as ArrayBuffer, 'spec.pdf'), never);
    expect(got?.problem).toBeNull();
    expect(got?.pages).toHaveLength(12);
    expect(got?.pages[0]).toMatchObject({ page: 1, label: null });
    // Headings printed apart stay apart.
    expect(got?.pages[0]?.text).toMatch(/TECHNICAL DATA\s+2000 Series/);
  });

  it('removes characters Postgres refuses', async () => {
    const got = await readPages(file('lift\u0000 over 14\'', 'sop.txt'), never);
    expect(got?.pages).toEqual([{ page: 1, label: null, text: "lift over 14'" }]);
    draw.pdf = fakePdf([[item('Height \ud83d limit for this wall', 10)]]);
    expect((await readPages(file('x', 'a.pdf'), never))?.pages[0]?.text).toBe('Height  limit for this wall');
  });

  it('transcribes only the pages without text', async () => {
    draw.pdf = fakePdf([[item('This page has plenty of its own text.', 10)], [item('3', 1)]]);
    const transcribe = vi.fn(async () => 'Scanned words');
    expect((await readPages(file('x', 'a.pdf'), transcribe))?.pages.map((p) => p.text)).toEqual(['This page has plenty of its own text.', 'Scanned words']);
    expect(transcribe).toHaveBeenCalledExactlyOnceWith('PAGE_JPEG', 2);
  });

  it('keeps the readable pages when a scan fails, and says which are missing', async () => {
    draw.pdf = fakePdf([[], [item('This page has plenty of its own text.', 10)], []]);
    const got = await readPages(file('x', 'a.pdf'), async () => { throw new Error('Limit reached.'); });
    expect(got?.pages.map((p) => p.page)).toEqual([2]);
    expect(got?.problem).toBe("2 scanned pages couldn't be read. Limit reached.");
  });

  it('refuses a file with too many pages', async () => {
    draw.pdf = { ...fakePdf([]), numPages: MAX_PAGES + 1 };
    await expect(readPages(file('x', 'a.pdf'), never)).rejects.toThrow('500 pages');
  });

  it('makes one page per sheet that has anything in it', async () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Model', 'STC'], ['2030', 51]]), 'Ratings');
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([]), 'Empty');
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Lift', 850]]), 'Rates');
    const got = await readPages(file(XLSX.write(book, { type: 'array', bookType: 'xlsx' }), 'a.xlsx'), never);
    expect(got?.pages).toEqual([{ page: 1, label: 'Ratings', text: 'Model,STC\n2030,51' }, { page: 2, label: 'Rates', text: 'Lift,850' }]);
  });

  it('reads a CSV as text without a sheet name', async () => {
    expect((await readPages(file('Model,Height\n2030,20\'', 'a.csv', 'text/csv'), never))?.pages).toEqual([{ page: 1, label: null, text: "Model,Height\n2030,20'" }]);
  });

  it('sends an image to be transcribed', async () => {
    const transcribe = vi.fn(async () => 'Label on the crate');
    expect((await readPages(file('x', 'photo.PNG', 'image/png'), transcribe))?.pages).toEqual([{ page: 1, label: null, text: 'Label on the crate' }]);
    expect(transcribe).toHaveBeenCalledExactlyOnceWith('IMAGE_JPEG', 1);
  });

  it('uses a scan it already has instead of reading it again', async () => {
    draw.pdf = fakePdf([[], []]);
    const transcribe = vi.fn(async () => 'new');
    expect((await readPages(file('x', 'a.pdf'), transcribe, { saved: new Map([[1, 'kept']]) }))?.pages.map((p) => p.text)).toEqual(['kept', 'new']);
    expect(transcribe).toHaveBeenCalledTimes(1);
  });

  it('never takes a printed page number for the page', async () => {
    draw.pdf = fakePdf([[item('Page 12', 1)]]);
    const failed = await readPages(file('x', 'a.pdf'), async () => { throw new Error('Limit reached.'); });
    expect(failed).toMatchObject({ pages: [], problem: expect.stringContaining('1 scanned page') });
    const transcribe = vi.fn(async () => 'The real page');
    expect((await readPages(file('x', 'a.pdf'), transcribe, { saved: new Map([[1, 'Page 12']]) }))?.pages[0]?.text).toBe('The real page');
  });

  it('stops at once when told to', async () => {
    draw.pdf = fakePdf([[], [], []]);
    const transcribe = vi.fn(async () => { throw new StopReading(); });
    await expect(readPages(file('x', 'a.pdf'), transcribe)).rejects.toThrow(StopReading);
    expect(transcribe).toHaveBeenCalledTimes(1);
  });

  it('explains a locked PDF', async () => {
    draw.pdf = Promise.reject(Object.assign(new Error('No password given'), { name: 'PasswordException' }));
    await expect(readPages(file('x', 'a.pdf'), never)).rejects.toThrow('password-protected');
  });

  it('reads a CSV saved by Excel on Windows', async () => {
    const got = await readPages(file(new Uint8Array([0x31, 0x34, 0xbd, 0x22]).buffer, 'a.csv'), never);
    expect(got?.pages[0]?.text).toBe('14½"');
  });

  it('splits very long text, so all of it can be searched', async () => {
    const got = await readPages(file(`${'Row of words\n'.repeat(20000)}the end`, 'long.txt'), never);
    expect(got!.pages.length).toBeGreaterThan(1);
    expect(Math.max(...got!.pages.map((p) => p.text.length))).toBeLessThanOrEqual(100_000);
    expect(got!.pages.map((p) => p.page)).toEqual(got!.pages.map((_, i) => i + 1));
    expect(got!.pages.at(-1)!.text.endsWith('the end')).toBe(true);
  });

  it('says when a type is not readable', async () => {
    expect(await readPages(file('x', 'drawing.dwg'), never)).toBeNull();
    expect(await readPages(file('x', 'old.doc', 'application/msword'), never)).toBeNull();
  });
});
