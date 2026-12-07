import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  log: [] as string[], failUpload: '', failInsert: '', pages: new Map<number, string>(), updates: [] as Record<string, unknown>[], failPages: '', gone: false,
  article: { updated_at: 'v1' } as Record<string, unknown> | null, stored: ['x.pdf'], exists: false, denied: false, sectionGone: false,
}));
vi.mock('@/lib/knowledge/pdf', () => ({ firstPageJpeg: async () => null }));
vi.mock('@/lib/knowledge/readFile', async (original) => ({ ...(await original<object>()), readPages: vi.fn() }));
// A small stand-in database: pages are kept by number, and an article saves only if its version still matches.
vi.mock('@/integrations/supabase/client', () => {
  type Row = { page: number; text: string };
  const from = (table: string) => {
    const filters: Record<string, unknown> = {};
    let verb = 'select';
    let values: unknown;
    const run = () => {
      if (table === 'knowledge_pages') {
        if (verb === 'upsert') {
          if (db.failPages) return { data: null, error: { message: 'no room', code: db.failPages } };
          for (const r of values as Row[]) db.pages.set(r.page, r.text);
          db.log.push(`pages:${(values as Row[]).length}`);
        }
        if (verb === 'delete') for (const n of [...db.pages.keys()]) if (!String(filters.keep ?? '').slice(1, -1).split(',').includes(String(n))) db.pages.delete(n);
        return { data: [...db.pages].map(([page, text]) => ({ page, label: null, text })), error: null };
      }
      if (table === 'knowledge_files' && verb === 'update') { db.updates.push(values as Record<string, unknown>); return { data: db.gone ? [] : [{ id: 'f' }], error: null }; }
      if (table === 'knowledge_files' && verb === 'insert') {
        const r = values as { filename: string };
        return r.filename === db.failInsert ? { data: null, error: { message: 'refused' } } : { data: { id: r.filename, ...r }, error: null };
      }
      if (table === 'knowledge_articles' && verb === 'insert') {
        db.log.push(`insert:${(values as { id: string }).id}`);
        return db.exists ? { data: null, error: { code: '23505', message: 'duplicate' } } : { data: { id: 'a', updated_at: 'v1' }, error: null };
      }
      if (table === 'knowledge_articles' && verb === 'update') {
        if (db.exists) db.log.push(`update:${filters.id}`);
        if (db.sectionGone && (values as { section_id: unknown }).section_id) return { data: null, error: { code: '23503', message: 'no section' } };
        return { data: !db.denied && db.article && (!filters.updated_at || filters.updated_at === db.article.updated_at) ? { id: 'a', updated_at: 'v2' } : null, error: null };
      }
      if (table === 'knowledge_articles' && verb === 'delete') return { data: [{ id: 'a' }], error: null };
      return { data: db.article, error: null };
    };
    const q: Record<string, unknown> = {};
    for (const v of ['insert', 'update', 'upsert', 'delete']) q[v] = (x: unknown) => { verb = v; values = x; return q; };
    Object.assign(q, {
      select: () => q, order: () => q, limit: () => q, single: () => q, maybeSingle: () => q,
      eq: (k: string, v: unknown) => { filters[k] = v; return q; }, not: (_: string, __: string, v: string) => { filters.keep = v; return q; },
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, no),
    });
    return q;
  };
  const storage = { from: () => ({
    upload: async (path: string) => ({ error: db.failUpload && path.endsWith(db.failUpload) ? { message: 'network' } : null }),
    list: async () => ({ data: db.stored.map((name) => ({ name })), error: null }),
    remove: async (paths: string[]) => { db.log.push(`remove:${paths.join()}`); return { error: null }; },
  }) };
  return { supabase: { from, storage, functions: { invoke: vi.fn() } } };
});
import { readPages, StopReading } from '@/lib/knowledge/readFile';
import { supabase } from '@/integrations/supabase/client';
import { addFiles, ChangedElsewhere, SaveStopped, deleteArticle, fileState, MAX_BYTES, readInto, saveArticle, suggestArticle, type KnowledgeArticle, type KnowledgeFile } from '@/services/knowledgeService';

const file = (name: string, size = 10) => Object.defineProperty(new File(['x'], name), 'size', { value: size });
const row = (over: Partial<KnowledgeFile> = {}) => ({
  id: 'f', organization_id: 'o', article_id: 'a', filename: 'a.pdf', status: 'reading', error: null, updated_at: '2026-12-07T12:00:00Z', ...over,
}) as KnowledgeFile;

beforeEach(() => { Object.assign(db, { log: [], failUpload: '', failInsert: '', pages: new Map(), updates: [], failPages: '', gone: false, article: { updated_at: 'v1' }, stored: ['x.pdf'], exists: false, denied: false, sectionGone: false }); });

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
    expect(db.log).toHaveLength(1);
    expect(db.log[0]).toMatch(/^remove:o\/a\/.*c\.pdf$/);
  });
});

describe('readInto', () => {
  const pages = (n: number) => Array.from({ length: n }, (_, i) => ({ page: i + 1, label: null, text: 't' }));

  it('replaces the old pages, saves in batches, then says ready', async () => {
    db.pages.set(900, 'from an older read');
    vi.mocked(readPages).mockResolvedValue({ pages: pages(120), problem: null });
    await readInto(row(), file('a.pdf'));
    expect(db.log).toEqual(['pages:50', 'pages:50', 'pages:20']);
    expect(db.pages.size).toBe(120);
    expect(db.updates.at(-1)).toEqual({ status: 'ready', error: null });
  });

  it('a worse second read never erases what was already read', async () => {
    db.pages.set(1, 'scan one').set(2, 'scan two');
    vi.mocked(readPages).mockImplementation(async (_f, _t, o) => ({ pages: [{ page: 1, label: null, text: o!.saved!.get(1)! }], problem: "2 scanned pages couldn't be read." }));
    await readInto(row(), file('a.pdf'));
    expect([...db.pages.values()]).toEqual(['scan one', 'scan two']);
    expect(db.updates.at(-1)).toEqual({ status: 'failed', error: "2 scanned pages couldn't be read." });
  });

  it('keeps each scan as it is read, so a closed tab loses nothing paid for', async () => {
    vi.mocked(supabase.functions.invoke).mockResolvedValue({ data: { text: 'scan\u0000 text' }, error: null } as never);
    vi.mocked(readPages).mockImplementation(async (_f, transcribe) => { await transcribe('jpeg', 7); throw new Error('tab closed'); });
    await readInto(row(), file('a.pdf'));
    expect(db.pages.get(7)).toBe('scan text');
  });

  it('stops paying for a file that was deleted', async () => {
    db.gone = true;
    await readInto(row(), file('a.pdf'));
    expect(readPages).not.toHaveBeenCalled();
    db.gone = false; db.failPages = '23503';
    vi.mocked(supabase.functions.invoke).mockResolvedValue({ data: { text: 'x' }, error: null } as never);
    let thrown: unknown;
    vi.mocked(readPages).mockImplementation(async (_f, transcribe) => { await transcribe('jpeg', 1).catch((e) => { thrown = e; throw e; }); return null; });
    await readInto(row(), file('a.pdf'));
    expect(thrown).toBeInstanceOf(StopReading);
  });

  it('never stays on Reading after an error', async () => {
    vi.mocked(readPages).mockRejectedValue(new Error('Invalid PDF structure.'));
    await readInto(row(), file('a.pdf'));
    expect(db.updates.at(-1)).toEqual({ status: 'failed', error: 'Invalid PDF structure.' });
    vi.mocked(readPages).mockResolvedValue({ pages: pages(1), problem: null });
    db.failPages = 'XX000';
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
      pages: [{ page: 1, label: null, text: await transcribe('1', 1) }, { page: 2, label: null, text: await transcribe('2', 2) }], problem: null,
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

describe('saving an article', () => {
  const draft = { type: 'sop' as const, title: 'T', manufacturer: null, body: { type: 'doc', content: [] }, bodyText: '' };
  it('saves the version that was opened', async () => { expect(await saveArticle('o', 'a', draft, { opened: 'v1' })).toBe('v2'); });
  it('refuses when someone else changed it, and says when it is gone', async () => {
    db.article = { updated_at: 'v2', title: 'Theirs' };
    await expect(saveArticle('o', 'a', draft, { opened: 'v1' })).rejects.toThrow(ChangedElsewhere);
    db.article = null;
    await expect(saveArticle('o', 'a', draft, { opened: 'v1' })).rejects.toThrow(SaveStopped);
  });
  it('knows its own save when only the answer was lost', async () => {
    db.article = { updated_at: 'v2', type: 'sop', title: 'T', icon: null, manufacturer: null, section_id: null, body: { content: [], type: 'doc' } };
    expect(await saveArticle('o', 'a', { ...draft, title: 'T, more' }, { opened: 'v1', tried: draft })).toBe('v2');
  });
  it('creates an article once, even when the first answer was lost', async () => {
    db.exists = true;
    expect(await saveArticle('o', 'a', draft, { create: true })).toBe('v2');
    expect(db.log).toEqual(['insert:a', 'update:a']);
  });
  it('moves to General when its section was deleted meanwhile', async () => {
    db.sectionGone = true;
    expect(await saveArticle('o', 'a', { ...draft, type: 'general', sectionId: 'x' }, { opened: 'v1' })).toBe('v2');
  });
  it('tells someone who lost access, instead of blaming a coworker', async () => {
    db.denied = true;
    await expect(saveArticle('o', 'a', draft, { opened: 'v1' })).rejects.toThrow('can no longer edit');
  });
});

it('deleting an article removes every file stored for it, not only the ones on screen', async () => {
  db.stored = ['x.pdf', 'added-since.pdf'];
  await deleteArticle({ id: 'a', organization_id: 'o', files: [] } as unknown as KnowledgeArticle);
  expect(db.log).toEqual(['remove:o/a/x.pdf,o/a/added-since.pdf']);
});
