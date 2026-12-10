// The Drive upload Google Docs export and the signed-PDF copy share: one multipart request Drive can read.
import { afterEach, expect, it, vi } from 'vitest';
import { uploadToDrive } from '../../../supabase/functions/_shared/google/drive.ts';

afterEach(() => vi.unstubAllGlobals());

it('sends HTML with a Google Doc type, so Drive converts it, into the given folder', async () => {
  // jsdom's Blob can't be read back, so keep the parts it was given.
  vi.stubGlobal('Blob', class { constructor(public parts: unknown[]) {} });
  const fetch = vi.fn(async () => new Response(JSON.stringify({ id: 'f1', webViewLink: 'https://docs.google.com/x' })));
  vi.stubGlobal('fetch', fetch);
  const file = await uploadToDrive('tok', { name: "P1 O'Brien", folderId: 'fold', body: '<p>Hi</p>', contentType: 'text/html; charset=UTF-8', saveAs: 'application/vnd.google-apps.document' });

  expect(file).toEqual({ fileId: 'f1', webViewLink: 'https://docs.google.com/x' });
  const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  const boundary = (init.headers as Record<string, string>)['Content-Type']?.split('boundary=')[1];
  const body = (init.body as unknown as { parts: string[] }).parts.join('');
  const [, meta = '', content] = body.split(`--${boundary}`);
  expect(JSON.parse(meta.split('\r\n\r\n')[1] ?? '')).toEqual({ name: "P1 O'Brien", mimeType: 'application/vnd.google-apps.document', parents: ['fold'] });
  expect(content).toContain('Content-Type: text/html');
  expect(content).toContain('<p>Hi</p>');
  expect(body.endsWith(`--${boundary}--`)).toBe(true);
});

it('throws with what Drive said when it refuses', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('insufficient scope', { status: 403 })));
  await expect(uploadToDrive('tok', { name: 'x', folderId: null, body: new Uint8Array(1), contentType: 'application/pdf' })).rejects.toThrow(/403.*insufficient scope/);
});
