import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../../api/render-pdf.ts';

const call = (body: BodyInit | null, headers: Record<string, string> = {}) =>
  POST(new Request('http://x/api/render-pdf', { method: 'POST', body, headers }));

describe('POST /api/render-pdf refusals', () => {
  beforeEach(() => vi.stubEnv('PDF_RENDER_SECRET', 's3cret'));
  afterEach(() => vi.unstubAllEnvs());

  it('401 without a secret header', async () => {
    expect((await call('{"html":"x"}')).status).toBe(401);
  });
  it('401 on a wrong secret, including one of a different length', async () => {
    expect((await call('{"html":"x"}', { 'x-render-secret': 's3cre' })).status).toBe(401);
    expect((await call('{"html":"x"}', { 'x-render-secret': 'a'.repeat(500) })).status).toBe(401);
  });
  it('fails closed when the secret is unset or empty', async () => {
    vi.stubEnv('PDF_RENDER_SECRET', '');
    expect((await call('{"html":"x"}', { 'x-render-secret': '' })).status).toBe(401);
    vi.stubEnv('PDF_RENDER_SECRET', undefined as unknown as string);
    expect((await call('{"html":"x"}', { 'x-render-secret': 'undefined' })).status).toBe(401);
  });
  it('413 when Content-Length says too big', async () => {
    const r = await call('{"html":"x"}', { 'x-render-secret': 's3cret', 'content-length': String(3 * 1024 * 1024) });
    expect(r.status).toBe(413);
  });
  it('413 on bytes actually received, whatever the header claims', async () => {
    const big = JSON.stringify({ html: 'a'.repeat(2 * 1024 * 1024 + 10) });
    expect((await call(big, { 'x-render-secret': 's3cret', 'content-length': '10' })).status).toBe(413);
  });
  it('400 on a body that is not {html: string}', async () => {
    expect((await call('nope', { 'x-render-secret': 's3cret' })).status).toBe(400);
    expect((await call('{"html":5}', { 'x-render-secret': 's3cret' })).status).toBe(400);
  });
});

describe('POST /api/render-pdf outcomes', () => {
  const run = async (fail: Error | null) => {
    vi.resetModules();
    vi.doMock('../../../api/_browser.ts', () => ({ htmlToPdf: async () => { if (fail) throw fail; return new Uint8Array([37, 80, 68, 70]); } }));
    const { POST: post } = await import('../../../api/render-pdf.ts');
    return post(new Request('http://x/api/render-pdf', { method: 'POST', body: '{"html":"<p>secret text</p>"}', headers: { 'x-render-secret': 's3cret' } }));
  };
  beforeEach(() => vi.stubEnv('PDF_RENDER_SECRET', 's3cret'));
  afterEach(() => { vi.unstubAllEnvs(); vi.doUnmock('../../../api/_browser.ts'); });

  it('200 with the PDF bytes', async () => {
    const r = await run(null);
    expect([r.status, r.headers.get('content-type')]).toEqual([200, 'application/pdf']);
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(new Uint8Array([37, 80, 68, 70]));
  });
  it('422 with the reason when the document cannot be printed as written', async () => {
    const e = Object.assign(new Error('A table is too wide for the page.'), { name: 'Unrenderable' });
    const r = await run(e);
    expect(r.status).toBe(422);
    expect(await r.json()).toEqual({ error: 'A table is too wide for the page.' });
  });
  it('503 with retry-after when Chrome went away mid-render', async () => {
    const r = await run(Object.assign(new Error('Try again.'), { name: 'Interrupted' }));
    expect([r.status, r.headers.get('retry-after')]).toEqual([503, '2']);
  });
  it('504 on a timeout, and a bare 500 that leaks neither html nor the secret', async () => {
    expect((await run(Object.assign(new Error('t'), { name: 'Timeout' }))).status).toBe(504);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await run(new Error('boom <p>secret text</p> s3cret'));
    expect(r.status).toBe(500);
    expect(await r.text()).not.toMatch(/secret/);
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/secret/);
    spy.mockRestore();
  });
});
