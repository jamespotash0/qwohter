// The engine's reads and writes against a small in-memory stand-in for supabase-js.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeDeps } from '../../../supabase/functions/proposal-engine/deps.ts';
import { price } from '../../../supabase/functions/_shared/bid/pricing.ts';
import type { SavedVersion } from '../../../supabase/functions/_shared/proposal-engine/types.ts';
import { line, markup, snap } from './fixtures/quote';

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

/** Applies the filters it is given, so a missing one lets the wrong row through. */
function client(tables: Tables, opts: { failing?: string; insertError?: { code: string; message: string }; file?: Uint8Array } = {}) {
  const inserts: [string, Row][] = [];
  const downloads: string[] = [];
  const from = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    let inserted = false;
    const result = () => (opts.failing === table ? { data: null, error: { message: 'down' }, count: null }
      : inserted && opts.insertError ? { data: null, error: opts.insertError } : { data: rows, error: null, count: rows.length });
    const one = async () => { const r = result(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : null }; };
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
      neq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] !== v); return q; },
      lte: (c: string, v: number) => { rows = rows.filter((r) => (r[c] as number) <= v); return q; },
      order: (c: string, o?: { ascending: boolean }) => { rows.sort((a, b) => (Number(a[c]) - Number(b[c])) * (o?.ascending === false ? -1 : 1)); return q; },
      limit: (n: number) => { rows = rows.slice(0, n); return q; },
      insert: (row: Row) => { inserts.push([table, row]); inserted = true; rows = [{ id: 'new-id', ...row }]; return q; },
      maybeSingle: one, single: one,
      then: (ok: (r: unknown) => unknown) => Promise.resolve(result()).then(ok),
    };
    return q;
  };
  const storage = { from: (bucket: string) => ({ download: async (path: string) => {
    downloads.push(`${bucket}/${path}`);
    return opts.file ? { data: { arrayBuffer: async () => opts.file!.buffer }, error: null } : { data: null, error: { message: 'Object not found' } };
  } }) };
  return { from, storage, inserts, downloads };
}

const today = new Date().toISOString().slice(0, 10);
const req = { proposalId: 'p1', variationId: 'v1', today };
const snapshot = snap([line('a'), line('b', 'v2')]);
const version = (id: string, proposal_id: string) => ({ id, proposal_id, number: 1, snapshot, ops: [markup(30)], totals: price(snapshot, [markup(30)]) });
const data = (over: Tables = {}): Tables => ({
  proposals: [{ id: 'p1', organization_id: 'org-1', flow: 'quote', status: 'Draft', current_version_id: 'ver-1', proposal_number: 'P1', client_name: 'Pat' }],
  organizations: [{ id: 'org-1', name: 'Dealer', logo_data: { logo_url: 'org-1/logo.png' }, proposal_engine_enabled: false }],
  proposal_versions: [version('ver-1', 'p1'), version('ver-9', 'p9')],
  proposal_variations: [{ id: 'v1', proposal_id: 'p1', status: 'active' }, { id: 'v2', proposal_id: 'p9', status: 'active' }, { id: 'v3', proposal_id: 'p1', status: 'archived' }],
  proposal_kits: [{ organization_id: 'org-2', terms: { depositPct: 90 }, rules_md: 'theirs', locked_blocks: {} }, { organization_id: 'org-1', terms: { depositPct: 40 }, rules_md: 'ours', locked_blocks: {} }],
  ...over,
});
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const setup = (tables = data(), opts: Parameters<typeof client>[1] = {}, request: object = req, anthropic: unknown = {}) => {
  const caller = client(tables, { file: PNG, ...opts });
  const admin = client({}, opts);
  return { caller, admin, deps: makeDeps(caller, admin, 'user-1', anthropic as never, { ...req, ...request }, Date.now()) };
};
afterEach(() => vi.restoreAllMocks());

describe('loading a proposal', () => {
  it('reads the current version and this company\'s terms, as the caller', async () => {
    const { deps, admin } = setup();
    const loaded = await deps.loadProposal('p1');
    expect(loaded).toMatchObject({ orgId: 'org-1', quote: { variationId: 'v1', versionId: 'ver-1' }, view: { terms: { depositPct: '40' }, company: { logo: expect.stringMatching(/^logo:/) } }, logo: expect.stringMatching(/^data:image\/png/) });
    expect(admin.inserts).toEqual([]);
    expect(await deps.loadKit('org-1')).toMatchObject({ rulesMd: 'ours' });
  });
  it('is null when the caller can\'t see it', async () => expect(await setup(data({ proposals: [] })).deps.loadProposal('p1')).toBeNull());
  it('ignores a current version that belongs to another proposal', async () => {
    const t = data();
    t.proposals![0]!.current_version_id = 'ver-9';
    expect(await setup(t).deps.loadProposal('p1')).toEqual({ status: 409, error: 'Price this proposal first.' });
  });
  it.each([['another proposal\'s', 'v2'], ['an archived', 'v3'], ['an unknown', 'v4']])('refuses %s variation', async (_, variationId) => {
    expect(await setup(data(), {}, { variationId }).deps.loadProposal('p1')).toEqual({ status: 404, error: 'That variation is no longer on this proposal.' });
  });
  it('refuses a locked proposal, and lets a won one with an open change order through', async () => {
    const t = data();
    t.proposals![0]!.status = 'Won';
    expect(await setup(t).deps.loadProposal('p1')).toMatchObject({ status: 409 });
    t.change_orders = [{ proposal_id: 'p1', status: 'open' }];
    expect(await setup(t).deps.loadProposal('p1')).toHaveProperty('view');
  });
  it('checks the flag for legacy proposals only', async () => {
    const t = data();
    t.proposals![0]!.flow = 'legacy';
    expect(await setup(t).deps.loadProposal('p1')).toMatchObject({ status: 403 });
  });
  it('checks the date before reading anything else', async () => {
    expect(await setup(data(), { failing: 'organizations' }, { today: '2020-01-01' }).deps.loadProposal('p1')).toMatchObject({ status: 400 });
  });
});

describe('samples and spend', () => {
  const t = () => data({
    proposal_kit_samples: [{ organization_id: 'org-2', storage_path: 'org-2/theirs.pdf', filename: 'theirs.pdf', mime: 'application/pdf', created_at: 1 }, { organization_id: 'org-1', storage_path: 'org-1/ours.pdf', filename: 'ours.pdf', mime: 'application/pdf', created_at: 2 }],
    proposal_ai_spend_monthly: [{ organization_id: 'org-2', cost_usd: 99, month: monthStart }, { organization_id: 'org-1', cost_usd: 1, month: monthStart }],
    memberships: [{ organization_id: 'org-2', status: 'Active' }, { organization_id: 'org-1', status: 'Active' }, { organization_id: 'org-1', status: 'Inactive' }],
  });
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
  it('are this company\'s only, for someone who belongs to two', async () => {
    const { deps, caller } = setup(t());
    expect((await deps.loadSamples('org-1')).map((s) => s.title)).toEqual(['ours.pdf']);
    expect(caller.downloads).toEqual(['proposal-kit-samples/org-1/ours.pdf']);
    expect(await deps.monthSpend('org-1')).toEqual({ usd: 1, seats: 1 });
  });
});

describe('the logo', () => {
  const load = async (logo_data: unknown, opts = {}) => {
    const t = data();
    t.organizations![0]!.logo_data = logo_data;
    const x = setup(t, opts);
    return { loaded: await x.deps.loadProposal('p1') as { logo: string }, downloads: x.caller.downloads, admin: x.admin.downloads };
  };
  it('comes from this company\'s folder, as the caller', async () => {
    const r = await load({ logo_url: 'org-1/logo.png' });
    expect(r.downloads).toEqual(['organization-logos/org-1/logo.png']);
    expect(r.admin).toEqual([]);
  });
  it.each([[{ logo_url: 'org-2/logo.png' }], [{ logo_url: 'org-1/../org-2/logo.png' }], [{ logo_url: 5 }], [{}], [null], ['org-1/logo.png']])('is never fetched for %j', async (logo) => {
    const r = await load(logo);
    expect(r.downloads).toEqual([]);
    expect(r.loaded.logo).toBe('');
  });
  it('is left out when it can\'t be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await load({ logo_url: 'org-1/logo.png' }, { file: undefined })).loaded.logo).toBe('');
  });
});

describe('the latest document', () => {
  const render = (version: number, variation_id: string | null, proposal_id = 'p1') => ({ id: `r${version}`, version, proposal_id, variation_id, proposal_version_id: 'ver-1', template_html: 't', view_snapshot: { a: 1, locked: { terms: 'T' } }, locked_overrides: null });
  const latest = (rows: Row[]) => setup(data({ proposal_renders: rows })).deps.latestVersion('p1', 'v1');
  it('is the variation\'s own, with the proposal\'s next number', async () => {
    expect(await latest([render(1, 'v1'), render(2, 'v2'), render(9, 'v1', 'p9')])).toMatchObject({ nextVersion: 3, latest: { renderId: 'r1', variationId: 'v1', locked: { terms: 'T' }, view: { a: 1 }, lockedOverrides: {} } });
  });
  it('is any variation\'s when it has none', async () => expect(await latest([render(1, null), render(2, 'v2')])).toMatchObject({ nextVersion: 3, latest: { renderId: 'r2', variationId: 'v2' } }));
  it('starts at one', async () => expect(await latest([])).toEqual({ latest: null, nextVersion: 1 }));
  it('is an error, not "none", when the read fails', async () => {
    await expect(setup(data(), { failing: 'proposal_renders' }).deps.latestVersion('p1', 'v1')).rejects.toThrow(/Could not load/);
  });
});

describe('saving', () => {
  const doc = { proposalId: 'p1', orgId: 'org-1', version: 2, template: 't', view: { a: 1 }, source: 'draft', inputTokens: 1, outputTokens: 1, costUsd: 0, lockedOverrides: {}, variationId: 'v1', proposalVersionId: 'ver-1', locked: { terms: 'T' } } as unknown as SavedVersion;
  it('pins the document and keeps its closing text, with the service role', async () => {
    const { deps, admin, caller } = setup();
    expect(await deps.saveVersion(doc)).toEqual({ id: 'new-id' });
    expect(admin.inserts).toEqual([['proposal_renders', expect.objectContaining({ organization_id: 'org-1', proposal_id: 'p1', version: 2, variation_id: 'v1', proposal_version_id: 'ver-1', created_by: 'user-1', view_snapshot: { a: 1, locked: { terms: 'T' } } })]]);
    expect(caller.inserts).toEqual([]);
  });
  it('reports a taken number as a conflict and anything else as an error', async () => {
    expect(await setup(data(), { insertError: { code: '23505', message: 'taken' } }).deps.saveVersion(doc)).toBe('conflict');
    await expect(setup(data(), { insertError: { code: '23503', message: 'no such variation' } }).deps.saveVersion(doc)).rejects.toThrow(/no such variation/);
  });
});

describe('calling the model', () => {
  const call = { model: 'm', system: [], messages: [], maxTokens: 77 };
  const withCreate = (create: unknown) => setup(data(), {}, {}, { messages: { create } }).deps;
  it('stops at the time it was given', async () => {
    const hang = (_: unknown, o: { signal: AbortSignal }) => new Promise((_ok, no) => o.signal.addEventListener('abort', () => no(new Error('aborted'))));
    expect(await withCreate(hang).callModel(call, 20)).toMatchObject({ stopReason: 'timeout' });
  });
  it('passes other failures on, and the reply\'s size limit in', async () => {
    const create = vi.fn().mockRejectedValue(new Error('overloaded'));
    await expect(withCreate(create).callModel(call, 1000)).rejects.toThrow('overloaded');
    expect(create.mock.calls[0]![0]).toMatchObject({ max_tokens: 77 });
  });
  it('leaves time to save within 140 seconds', () => {
    const left = setup().deps.timeLeft();
    expect(left).toBeGreaterThan(120_000);
    expect(left).toBeLessThanOrEqual(125_000);
  });
});
