import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadRequest, matchesPrice, renderPdf } from '@shared/signing/make-pdf.ts';

const env = { url: 'http://pdf.test', secret: 's' };
const pdf = () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'application/pdf' } });
const refuse = (status: number, error = '') => Response.json({ error }, { status });
const answers = (...list: (Response | Error)[]) => vi.fn<typeof fetch>(async () => { const r = list.shift()!; if (!(r instanceof Response)) throw r; return r; });

describe('renderPdf', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const run = async (fetcher: typeof fetch) => {
    const result = renderPdf('<p>Hi</p>', env, fetcher).catch((e: Error & { status?: number }) => ({ status: e.status, message: e.message }));
    await vi.runAllTimersAsync();
    return result;
  };

  it('sends the page with the secret and returns the file', async () => {
    const fetcher = answers(pdf());
    expect(await run(fetcher)).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetcher.mock.calls[0]![1]).toMatchObject({ method: 'POST', headers: { 'x-render-secret': 's' }, body: JSON.stringify({ html: '<p>Hi</p>' }) });
  });

  it('tries once more when Chrome went away, and only once', async () => {
    expect(await run(answers(refuse(503), pdf()))).toEqual(new Uint8Array([1, 2, 3]));
    const twice = answers(refuse(503), refuse(503), pdf());
    expect(await run(twice)).toEqual({ status: 502, message: "The PDF couldn't be made. Try again." });
    expect(twice).toHaveBeenCalledTimes(2);
  });

  it("passes on what's wrong with the document, and explains the rest", async () => {
    expect(await run(answers(refuse(422, 'A row is wider than the page.')))).toEqual({ status: 422, message: 'A row is wider than the page.' });
    expect(await run(answers(refuse(413)))).toEqual({ status: 422, message: 'This document is too large for a PDF. Use a smaller logo.' });
    expect(await run(answers(refuse(504)))).toEqual({ status: 504, message: 'Making the PDF took too long. Try again.' });
    expect(await run(answers(new DOMException('late', 'TimeoutError')))).toEqual({ status: 504, message: 'Making the PDF took too long. Try again.' });
    expect(await run(answers(new TypeError('offline')))).toEqual({ status: 502, message: "The PDF couldn't be made. Try again." });
  });

  it('never takes a web page for a PDF', async () => {
    expect(await run(answers(new Response('<html>', { headers: { 'content-type': 'text/html' } })))).toEqual({ status: 502, message: "The PDF couldn't be made. Try again." });
  });

  it('says which settings are missing, for the log', async () => {
    await expect(renderPdf('x', {}, answers())).rejects.toThrow('PDF_RENDER_URL or PDF_RENDER_SECRET is not set');
  });
});

describe('a download', () => {
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  it('needs its three ids', () => {
    const ids = { proposalId: id(1), variationId: id(2), renderId: id(3) };
    expect(downloadRequest({ ...ids, extra: 1 })).toEqual(ids);
    expect(downloadRequest({ ...ids, renderId: 'x' })).toEqual({ error: 'renderId is required' });
    expect(downloadRequest(null)).toEqual({ error: 'proposalId is required' });
  });

  it("is refused when the printed total isn't that version's", () => {
    const totals = { variations: [{ variationId: 'A', sellCents: 5437000 }, { variationId: 'B', sellCents: 100 }] };
    expect(matchesPrice('$54,370.00', totals, 'A')).toBe(true);
    expect(matchesPrice('$54,370.00', totals, 'B')).toBe(false);
    expect(matchesPrice('$54,370.00', null, 'A')).toBe(false);
  });
});
