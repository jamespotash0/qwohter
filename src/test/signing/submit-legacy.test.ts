// The real submit-signature handler for a legacy link whose signature row gets an error; the database is a stand-in.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';

type Handler = (req: Request) => Promise<Response>;
const { state } = vi.hoisted(() => ({ state: { handler: null as unknown, db: null as unknown } }));
vi.mock('https://deno.land/std@0.168.0/http/server.ts', () => ({ serve: (h: unknown) => { state.handler = h; } }));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({ createClient: () => state.db }));
vi.mock('https://esm.sh/pdf-lib@1.17.1', () => import('pdf-lib'));
import { MAYBE_SIGNED } from '../../../supabase/functions/_shared/signing/settle.ts';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const TOKEN = '3f0e6a52-7f0f-4c5e-9d0a-0d6b8a1c2e3f';
const lost = { message: 'TypeError: fetch failed', code: '' };
let pdf: Uint8Array;
let updates: [string, Record<string, unknown>][], looks: Record<string, unknown>[], removed: number;

/** `error` answers the insert; the row shows from lookup number `foundAt` on. */
function database(error: object | null, foundAt = Infinity) {
  let inserted: Record<string, unknown> = {};
  const rows: Record<string, object> = {
    proposal_signing_tokens: { id: 't', proposal_id: 'p', status: 'Viewed', expires_at: null, unsigned_pdf_path: 'o/p/1_unsigned_x.pdf', render_id: null },
    proposals: { id: 'p', organization_id: 'o', proposal_number: 'P1', project_name: 'Hall', form_data: {}, created_by: null },
  };
  const from = (table: string) => {
    const where: Record<string, unknown> = {};
    const answer = () => {
      if (table !== 'proposal_signatures') return { data: rows[table] ?? null, error: null };
      looks.push(where);
      const ours = where.signing_token_id === 't' && where.signed_at === inserted.signed_at;
      return { data: ours && looks.length >= foundAt ? { id: 's' } : null, error: null };
    };
    const query = {
      select: () => query, limit: () => query, eq: (k: string, v: unknown) => { where[k] = v; return query; },
      single: async () => answer(), maybeSingle: async () => answer(),
      insert: async (row: Record<string, unknown>) => { if (table === 'proposal_signatures') { inserted = row; return { error }; } return { error: null }; },
      update: (row: Record<string, unknown>) => { updates.push([table, row]); return query; },
      then: (done: (v: unknown) => void) => done({ data: null, error: null }),
    };
    return query;
  };
  return {
    from, rpc: async () => ({ data: null }),
    storage: { from: () => ({
      download: async () => ({ data: { arrayBuffer: async () => pdf.slice().buffer }, error: null }), upload: async () => ({ error: null }),
      createSignedUrl: async () => ({ data: { signedUrl: 'u' }, error: null }), remove: async () => { removed++; return { error: null }; },
    }) },
  };
}
async function submit(db: object) {
  state.db = db;
  const body = JSON.stringify({ token: TOKEN, signatureData: PNG, signatureType: 'draw', signerName: 'Jane', signerEmail: 'jane@example.test' });
  const res = await (state.handler as Handler)(new Request('http://x', { method: 'POST', body }));
  return [res.status, await res.json()] as const;
}
const won = () => updates.some(([table, row]) => table === 'proposals' && row.status === 'Won');

beforeAll(async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  pdf = await doc.save();
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  const wait = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', (f: () => void) => wait(f, 0));
  for (const how of ['log', 'error', 'warn'] as const) vi.spyOn(console, how).mockImplementation(() => {});
  await import('../../../supabase/functions/submit-signature/index.ts');
});

describe('a legacy signature whose row got an error', () => {
  beforeEach(() => { updates = []; looks = []; removed = 0; });

  it('goes on to Won when the row was saved and only the answer was lost, even a moment later', async () => {
    for (const foundAt of [1, 3]) {
      updates = []; looks = [];
      expect(await submit(database(lost, foundAt))).toMatchObject([200, { success: true }]);
      expect(looks).toHaveLength(foundAt);
      expect(won()).toBe(true);
    }
  });

  it('offers another try only when the database certainly refused it', async () => {
    expect(await submit(database({ message: 'violates check constraint', code: '23514' }))).toMatchObject([500, { retry: true }]);
    expect(won()).toBe(false);
  });

  it("says it couldn't be confirmed, without another try, when the row can't be found", async () => {
    expect(await submit(database(lost))).toEqual([500, { error: MAYBE_SIGNED }]);
    expect(looks.length).toBeGreaterThan(1);
    expect(won()).toBe(false);
  });

  it('never deletes the signed PDF: every attempt on a legacy link shares its path', async () => {
    await submit(database({ message: 'x', code: '23514' }));
    await submit(database(lost));
    expect(removed).toBe(0);
  });
});
