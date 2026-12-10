// The Drive upload Google Docs export and the signed-PDF copy share: one multipart request Drive can read.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { orgFolder, uploadToDrive } from '../../../supabase/functions/_shared/google/drive.ts';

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

describe('orgFolder', () => {
  const db = () => {
    const update = vi.fn(() => ({ eq: vi.fn(async () => ({})) }));
    return { update, admin: { from: () => ({ update }) } };
  };

  it('keeps a folder the app can reach', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ id: 'mine', trashed: false })));
    vi.stubGlobal('fetch', fetch);
    const { admin, update } = db();
    expect(await orgFolder(admin, 't', 'tok', 'mine')).toBe('mine');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
  });

  it('makes and remembers a Qwohter folder when the stored one is out of reach and none exists', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ files: [] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'made' })));
    vi.stubGlobal('fetch', fetch);
    const { admin, update } = db();
    expect(await orgFolder(admin, 't', 'tok', 'typed-in')).toBe('made');
    expect(JSON.parse((fetch.mock.calls[2] as [string, RequestInit])[1].body as string)).toEqual({ name: 'Qwohter', mimeType: 'application/vnd.google-apps.folder' });
    expect(update).toHaveBeenCalledWith({ drive_folder_id: 'made' });
  });

  it('reuses the Qwohter folder it made before a disconnect, instead of making a second', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ files: [{ id: 'earlier' }] })));
    vi.stubGlobal('fetch', fetch);
    const { admin, update } = db();
    expect(await orgFolder(admin, 't', 'tok', null)).toBe('earlier');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ drive_folder_id: 'earlier' });
  });
});
