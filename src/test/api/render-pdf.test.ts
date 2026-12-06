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
