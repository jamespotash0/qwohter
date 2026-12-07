import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  log: [] as string[], failUpload: '', failInsert: '', pages: [] as { page: number }[], updates: [] as Record<string, unknown>[], failPages: false,
}));
vi.mock('@/lib/knowledge/readFile', () => ({ readPages: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => {
  const done = (value: object) => Object.assign(Promise.resolve(value), {});
  const from = (table: string) => ({
    insert: (row: { filename?: string } | { page: number }[]) => {
      if (table === 'knowledge_pages') {
        db.log.push(`pages:${(row as { page: number }[]).length}`);
        if (db.failPages) return done({ error: { message: 'no room' } });
        db.pages.push(...(row as { page: number }[]));
        return done({ error: null });
      }
      const r = row as { filename: string };
      const bad = r.filename === db.failInsert;
      return { select: () => ({ single: async () => (bad ? { data: null, error: { message: 'refused' } } : { data: { id: r.filename, ...r }, error: null }) }) };
    },
    update: (row: Record<string, unknown>) => { db.updates.push(row); return { eq: () => done({ error: null }) }; },
    delete: () => ({ eq: () => { db.log.push(`delete:${table}`); return done({ error: null }); } }),
  });
  const storage = { from: () => ({
    upload: async (path: string) => ({ error: db.failUpload && path.endsWith(db.failUpload) ? { message: 'network' } : null }),
    remove: async (paths: string[]) => { db.log.push(`remove:${paths.length}`); return { error: null }; },
  }) };
  return { supabase: { from, storage, functions: { invoke: vi.fn() } } };
});
import { readPages } from '@/lib/knowledge/readFile';
import { supabase } from '@/integrations/supabase/client';
import { addFiles, fileState, MAX_BYTES, readInto, suggestArticle, type KnowledgeFile } from '@/services/knowledgeService';

const file = (name: string, size = 10) => Object.defineProperty(new File(['x'], name), 'size', { value: size });
const row = (over: Partial<KnowledgeFile> = {}) => ({
  id: 'f', organization_id: 'o', article_id: 'a', filename: 'a.pdf', status: 'reading', error: null, updated_at: '2026-12-07T12:00:00Z', ...over,
}) as KnowledgeFile;

beforeEach(() => { Object.assign(db, { log: [], failUpload: '', failInsert: '', pages: [], updates: [], failPages: false }); });

describe('fileState', () => {
  const at = (minutes: number) => Date.parse('2026-12-07T12:00:00Z') + minutes * 60_000;
  it('tells a slow read from one whose tab was closed', () => {
    expect(fileState(row(), at(9))).toBe('reading');
    expect(fileState(row(), at(11))).toBe('stalled');
  });
  it('leaves finished files alone however old', () => {
    for (const status of ['ready', 'unsupported', 'failed'] as const) expect(fileState(row({ status }), at(9999))).toBe(status);
  });
});

describe('addFiles', () => {
  it('one bad file does not stop the rest', async () => {
    db.failUpload = 'b.pdf'; db.failInsert = 'c.pdf';
    const got = await addFiles('o', 'a', [file('a.pdf'), file('b.pdf'), file('c.pdf'), file('big.pdf', MAX_BYTES + 1), file('empty.pdf', 0), file('d.pdf')]);
    expect(got.added.map((a) => a.row.filename)).toEqual(['a.pdf', 'd.pdf']);
    expect(got.errors).toEqual(['b.pdf: network', 'c.pdf: refused', 'big.pdf is over 50 MB.', 'empty.pdf is empty.']);
    // The upload behind a refused row isn't left behind.
    expect(db.log).toEqual(['remove:1']);
  });
});

describe('readInto', () => {
  const pages = (n: number) => Array.from({ length: n }, (_, i) => ({ page: i + 1, label: null, text: 't' }));

  it('replaces the old pages, saves in batches, then says ready', async () => {
    vi.mocked(readPages).mockResolvedValue({ pages: pages(120), problem: null });
    await readInto(row(), file('a.pdf'));
    expect(db.log).toEqual(['delete:knowledge_pages', 'pages:50', 'pages:50', 'pages:20']);
    expect(db.updates[0]).toMatchObject({ status: 'reading', error: null });
    expect(db.updates.at(-1)).toEqual({ status: 'ready', error: null });
  });

  it('keeps what was read and says what was not', async () => {
    vi.mocked(readPages).mockResolvedValue({ pages: pages(2), problem: "1 scanned page couldn't be read." });
    await readInto(row(), file('a.pdf'));
    expect(db.pages).toHaveLength(2);
    expect(db.updates.at(-1)).toEqual({ status: 'failed', error: "1 scanned page couldn't be read." });
  });

  it('never stays on Reading after an error', async () => {
    vi.mocked(readPages).mockRejectedValue(new Error('Invalid PDF structure.'));
    await readInto(row(), file('a.pdf'));
    expect(db.updates.at(-1)).toEqual({ status: 'failed', error: 'Invalid PDF structure.' });
    vi.mocked(readPages).mockResolvedValue({ pages: pages(1), problem: null });
    db.failPages = true;
    await readInto(row(), file('a.pdf'));
    expect(db.updates.at(-1)).toEqual({ status: 'failed', error: 'no room' });
  });

  it('marks a type it cannot read', async () => {
    vi.mocked(readPages).mockResolvedValue(null);
    await readInto(row(), file('a.dwg'));
    expect(db.updates.at(-1)).toEqual({ status: 'unsupported', error: null });
  });
});

describe('suggestArticle', () => {
  it('reads the first page of a scan, and only that one', async () => {
    const invoke = vi.mocked(supabase.functions.invoke).mockImplementation((async (_: string, o: { body: Record<string, unknown> }) =>
      ({ data: 'image' in o.body ? { text: 'Install SOP' } : { title: String(o.body.text), type: 'sop', manufacturer: null }, error: null })) as never);
    vi.mocked(readPages).mockImplementation(async (_, transcribe) => ({
      pages: [{ page: 1, label: null, text: await transcribe('1') }, { page: 2, label: null, text: await transcribe('2') }], problem: null,
    }));
    expect((await suggestArticle('o', file('scan.pdf'))).title.trim()).toBe('Install SOP');
    expect(invoke.mock.calls.filter(([, o]) => 'image' in (o!.body as object))).toHaveLength(1);
  });

  it('uses the file name when the AI is unavailable', async () => {
    vi.mocked(supabase.functions.invoke).mockResolvedValue({ data: null, error: new Error('down') } as never);
    vi.mocked(readPages).mockRejectedValue(new Error('bad file'));
    expect(await suggestArticle('o', file('install_sop.pdf'))).toEqual({ title: 'install sop', type: 'general', manufacturer: null });
  });
});
