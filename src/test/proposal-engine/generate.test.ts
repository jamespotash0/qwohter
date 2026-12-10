import { describe, expect, it } from 'vitest';
import { costUsd, generate } from '../../../supabase/functions/_shared/proposal-engine/generate.ts';
import type { EngineDeps, LatestRender, ModelCall, ModelReply, ProposalView } from '../../../supabase/functions/_shared/proposal-engine/types.ts';
import { buildView } from '../../../supabase/functions/_shared/proposal-engine/view.ts';
import { orgRow, proposalRow } from './fixtures/proposal';

const locked = { terms: '<p>Terms</p>' };
const kit = { rulesMd: '# Rules', locked, samples: [{ title: 's.txt', text: 'sample' }] };
const usage = { input_tokens: 1000, output_tokens: 2000 };

const itemBlock = (id: string) => `<section data-block="item-${id}"><p>{{items.${id}.name}} {{items.${id}.price}}</p></section>`;
const templateFor = (v: ProposalView) =>
  `<header data-block="intro"><p>{{itemCount.words}} walls</p></header>\n${v.itemOrder.map(itemBlock).join('\n')}\n<footer data-block="end">{{pricing.total}}{{block:terms}}</footer>`;

type Row = ReturnType<typeof proposalRow>;
type Prev = Omit<LatestRender, 'renderId'>;

function fakeDeps(opts: { row?: Row; replies?: string[]; prev?: Prev;
  kit?: { rulesMd: string; locked: Record<string, string>; samples: { title: string; text: string }[] } | null;
  spend?: { usd: number; seats: number }; save?: 'ok' | 'conflict'; stopReason?: string; stopReasons?: string[] } = {}) {
  const calls: ModelCall[] = [];
  const saved: Parameters<EngineDeps['saveVersion']>[0][] = [];
  const usageRows: Parameters<EngineDeps['recordUsage']>[0][] = [];
  const replies = [...(opts.replies ?? [])];
  const stops = [...(opts.stopReasons ?? [])];
  const deps: EngineDeps = {
    loadProposal: async () => ({ orgId: 'org-1', view: buildView(opts.row ?? proposalRow(), orgRow()), logo: '' }),
    loadKit: async () => (opts.kit === undefined ? kit : opts.kit),
    loadSamples: async () => kit.samples,
    latestVersion: async () => ({ latest: opts.prev ? { ...opts.prev, renderId: `r${opts.prev.version}` } : null, nextVersion: (opts.prev?.version ?? 0) + 1 }),
    currentVersionId: async () => null,
    timeLeft: () => 100_000,
    logPrompt: async () => 'log-1',
    logDocument: async () => {},
    logFailed: async () => {},
    monthSpend: async () => opts.spend ?? { usd: 0, seats: 3 },
    callModel: async (call: ModelCall): Promise<ModelReply> => {
      calls.push(call);
      return { text: replies.shift() ?? '', usage, stopReason: stops.shift() ?? opts.stopReason ?? 'end_turn' };
    },
    saveVersion: async (v) => { saved.push(v); return opts.save === 'conflict' ? 'conflict' : { id: `r${v.version}` }; },
    recordUsage: async (u) => { usageRows.push(u); },
    loadRender: async () => null,
  };
  return { deps, calls, saved, usage: usageRows };
}

const view = buildView(proposalRow(), orgRow());
const req = { proposalId: 'prop-1' };

describe('generate', () => {
  it('drafts version 1 on Sonnet when there is no previous version', async () => {
    const { deps, calls, saved } = fakeDeps({ replies: [templateFor(view)] });
    const res = await generate(req, deps);
    expect(res).toMatchObject({ status: 200, version: 1, source: 'draft', model: 'claude-sonnet-5-5' });
    expect(calls[0].model).toBe('claude-sonnet-5-5');
    expect(calls[0].jsonSchema).toBeUndefined();
    expect(saved[0]).toMatchObject({ version: 1, source: 'draft', orgId: 'org-1' });
    expect('html' in res && res.html).toContain('<span class="f">$55,524.00</span>');
  });

  it('refills without calling the model when only a price changed', async () => {
    const row = proposalRow();
    row.form_data.pricing.sections[0].lineItems[0].sellPrice = 50000;
    const { deps, calls, saved } = fakeDeps({ row, prev: { version: 3, template: templateFor(view), view } });
    const res = await generate(req, deps);
    expect(res).toMatchObject({ status: 200, version: 4, source: 'refill', costUsd: 0 });
    expect(calls).toHaveLength(0);
    expect(saved[0].source).toBe('refill');
    expect('html' in res && res.html).toContain('$65,524.00');
  });

  it('patches on Haiku with the patch schema when an item is added', async () => {
    const row = proposalRow();
    row.form_data.products.items.push({ ...row.form_data.products.items[0], id: 'prod-d4', name: 'Wall D' });
    const patch = { replace: [], insert: [{ after: 'item-prod-c3', html: itemBlock('prod-d4') }], remove: [] };
    const { deps, calls } = fakeDeps({ row, prev: { version: 1, template: templateFor(view), view }, replies: [JSON.stringify(patch)] });
    const res = await generate(req, deps);
    expect(res).toMatchObject({ status: 200, version: 2, source: 'patch', model: 'claude-haiku-5-5' });
    expect(calls[0].jsonSchema).toBeDefined();
    expect(JSON.stringify(calls[0].messages)).toContain('Wall D');
  });

  it('drafts on Haiku when the org is over its monthly budget', async () => {
    const { deps, calls } = fakeDeps({ replies: [templateFor(view)], spend: { usd: 6, seats: 3 } });
    await generate(req, deps);
    expect(calls[0].model).toBe('claude-haiku-5-5');
  });

  it('retries once with the errors and sums the cost of both calls', async () => {
    const { deps, calls } = fakeDeps({ replies: ['<p>Total $5</p>', templateFor(view)] });
    const res = await generate(req, deps);
    expect(res).toMatchObject({ status: 200, source: 'draft' });
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls[1].messages)).toMatch(/Typed number/);
    expect('costUsd' in res && res.costUsd).toBeCloseTo(2 * costUsd('claude-sonnet-5-5', usage), 6);
  });

  it('returns 422 with details and saves nothing after two invalid replies', async () => {
    const { deps, saved } = fakeDeps({ replies: ['<p>1</p>', '<p>2</p>'] });
    const res = await generate(req, deps);
    expect(res).toMatchObject({ status: 422 });
    expect('details' in res && res.details?.length).toBeGreaterThan(0);
    expect(saved).toHaveLength(0);
  });

  it('returns 409 without calling the model when the org has no kit', async () => {
    const { deps, calls } = fakeDeps({ kit: null });
    expect(await generate(req, deps)).toEqual({ status: 409, error: 'Set up your proposal kit first.' });
    expect(calls).toHaveLength(0);
  });

  it('returns 409 without calling the model when locked text uses a slot that does not exist', async () => {
    const bad = { ...kit, locked: { terms: '<p>Labor is {{terms.laborType}}, {{info.isUnion}}.</p>' } };
    const { deps, calls } = fakeDeps({ kit: bad });
    expect(await generate(req, deps)).toEqual({
      status: 409, error: 'Fix your locked text: {{block:terms}} uses {{terms.laborType}}, which does not exist.',
    });
    expect(calls).toHaveLength(0);
  });

  it('returns 409 when another version was saved first', async () => {
    const { deps } = fakeDeps({ replies: [templateFor(view)], save: 'conflict' });
    expect(await generate(req, deps)).toEqual({ status: 409, error: 'A newer version was just created. Try again.' });
  });

  it('returns the current version without saving when nothing changed, whatever the key order', async () => {
    // Postgres JSONB returns object keys in its own order.
    const reverseKeys = (v: unknown): unknown => Array.isArray(v) ? v.map(reverseKeys)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reverseKeys(x)])) : v;
    const shuffled = reverseKeys(view) as ProposalView;
    const { deps, calls, saved } = fakeDeps({ prev: { version: 5, template: templateFor(view), view: shuffled } });
    const res = await generate(req, deps);
    expect(res).toMatchObject({ status: 200, version: 5, source: 'refill', costUsd: 0 });
    expect(saved).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it('patches instead of reusing the current version when the kit gained a locked block', async () => {
    const newKit = { ...kit, locked: { ...locked, warranty: '<p>Warranty</p>' } };
    const patch = { replace: [{ id: 'end', html: '<footer data-block="end">{{pricing.total}}{{block:terms}}{{block:warranty}}</footer>' }], insert: [], remove: [] };
    const { deps, calls, saved } = fakeDeps({ kit: newKit, prev: { version: 2, template: templateFor(view), view }, replies: [JSON.stringify(patch)] });
    const res = await generate(req, deps);
    expect(res).toMatchObject({ status: 200, version: 3, source: 'patch' });
    expect(JSON.stringify(calls[0].messages)).toContain('warranty');
    expect(saved).toHaveLength(1);
  });

  it('records the cost of every model call, including failed ones', async () => {
    const { deps, usage: used } = fakeDeps({ replies: ['<p>1</p>', '<p>2</p>'] });
    expect(await generate(req, deps)).toMatchObject({ status: 422 });
    expect(used).toHaveLength(2);
    expect(used[0]).toMatchObject({ orgId: 'org-1', proposalId: 'prop-1', model: 'claude-sonnet-5-5', inputTokens: 1000, outputTokens: 2000 });
    expect(used[0].costUsd).toBeCloseTo(costUsd('claude-sonnet-5-5', usage), 6);
  });

  it('returns 422 and records the cost when the model declines', async () => {
    const { deps, usage: used, saved } = fakeDeps({ replies: [templateFor(view)], stopReason: 'refusal' });
    expect(await generate(req, deps)).toEqual({ status: 422, error: 'The model declined to write this proposal.' });
    expect(used).toHaveLength(1);
    expect(saved).toHaveLength(0);
  });

  it('retries when a reply is cut off', async () => {
    const { deps, calls } = fakeDeps({ replies: ['<p>half', templateFor(view)], stopReasons: ['max_tokens', 'end_turn'] });
    expect(await generate(req, deps)).toMatchObject({ status: 200 });
    expect(JSON.stringify(calls[1].messages)).toMatch(/cut off/);
  });

  it('redrafts from scratch as the next version number', async () => {
    const { deps, calls } = fakeDeps({ prev: { version: 3, template: templateFor(view), view }, replies: [templateFor(view)] });
    const res = await generate({ ...req, redraft: true }, deps);
    expect(res).toMatchObject({ status: 200, version: 4, source: 'draft' });
    expect(calls[0].jsonSchema).toBeUndefined();
  });

  it('returns 404 for a missing proposal', async () => {
    const { deps } = fakeDeps();
    deps.loadProposal = async () => null;
    expect(await generate(req, deps)).toMatchObject({ status: 404 });
  });

  it.each(['{{terms.depositPct}}', '{{terms.paymentTerms}}'])('still refuses %s in locked text', async (slot) => {
    const { deps, calls } = fakeDeps({ kit: { ...kit, locked: { terms: `<p>${slot}</p>` } } });
    expect(await generate(req, deps)).toEqual({ status: 409, error: `Fix your locked text: {{block:terms}} uses ${slot}, which does not exist.` });
    expect(calls).toHaveLength(0);
  });

  it('keeps refilling templates that use what only quote proposals refuse', async () => {
    const old = templateFor(view).replace('<header data-block="intro"><p>',
      `<style data-block="css">p::before{content:"5"} b{background:image-set("x" 1x)} i{counter-reset:n 9}</style><header data-block="intro" class="{{company.name}}" style="color:{{company.name}}"><img alt="No 5" src="data:image/png;base64,AA"><p>&#53; or ５ or two hundred dollars `);
    const row = proposalRow();
    row.form_data.pricing.sections[0].lineItems[0].sellPrice = 50000;
    const { deps, calls } = fakeDeps({ row, prev: { version: 3, template: old, view } });
    const res = await generate(req, deps);
    expect(res).toMatchObject({ status: 200, version: 4, source: 'refill' });
    expect('html' in res && res.html).toContain('src="data:image/png;base64,AA"');
    expect(calls).toHaveLength(0);
  });

  it('carries no quote fields in its result', async () => {
    const { deps, calls, saved } = fakeDeps({ replies: [templateFor(view)] });
    const res = await generate(req, deps);
    expect(res).toMatchObject({ renderId: 'r1' });
    expect(res).not.toHaveProperty('proposalVersionId');
    expect(saved[0].variationId).toBeUndefined();
    expect(calls[0].system[0].text).toMatch(/operable wall dealer/);
  });

  it('prices tokens per model', () => {
    expect(costUsd('claude-haiku-5-5', { input_tokens: 1e6, output_tokens: 1e6 })).toBeCloseTo(0.6, 6);
    expect(costUsd('claude-sonnet-5-5', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1e6 })).toBeCloseTo(0.1, 6);
  });
});

describe('locked text edits', () => {
  const lockedKit = { ...kit, locked: { terms: '<p>Net 30. Late fee 1.5% per month.</p>' } };
  const prev = { version: 3, template: templateFor(view), view };
  const ask = { ...req, instruction: 'Drop the late fee from the terms' };
  const reason = 'The user asked to drop the late fee.';
  const reply = (html: string, name = 'terms') =>
    JSON.stringify({ replace: [], insert: [], remove: [], locked: [{ name, html, reason }] });

  it('applies a requested edit for this proposal only, and says what changed', async () => {
    const { deps, saved } = fakeDeps({ kit: lockedKit, prev, replies: [reply('<p>Net 30.</p>')] });
    const res = await generate(ask, deps);
    expect(res).toMatchObject({ status: 200, source: 'patch', lockedChanges: [{ name: 'terms', reason }] });
    expect('html' in res && res.html).toContain('<p>Net 30.</p>');
    expect('html' in res && res.html).not.toContain('1.5%');
    expect(saved[0].lockedOverrides).toEqual({ terms: { html: '<p>Net 30.</p>', reason } });
  });

  it('shows the current locked text to the model only on a user request', async () => {
    const { deps, calls } = fakeDeps({ kit: lockedKit, prev, replies: [reply('<p>Net 30.</p>')] });
    await generate(ask, deps);
    expect(JSON.stringify(calls[0].messages)).toContain('Late fee 1.5% per month.');
  });

  it('explains a declined request and saves nothing when nothing changed', async () => {
    const note = 'The company rules do not allow changing the acceptance text.';
    const { deps, saved } = fakeDeps({ kit: lockedKit, prev, replies: [JSON.stringify({ replace: [], insert: [], remove: [], locked: [], note })] });
    const res = await generate(ask, deps);
    expect(res).toMatchObject({ status: 200, version: 3, note });
    expect(saved).toHaveLength(0);
  });

  it('keeps an edited locked text in later versions', async () => {
    const row = proposalRow();
    row.form_data.pricing.sections[0].lineItems[0].sellPrice = 50000;
    const lockedOverrides = { terms: { html: '<p>Net 30.</p>', reason } };
    const { deps, saved } = fakeDeps({ row, kit: lockedKit, prev: { ...prev, lockedOverrides } });
    const res = await generate(req, deps);
    expect(res).toMatchObject({ status: 200, source: 'refill' });
    expect('html' in res && res.html).toContain('<p>Net 30.</p>');
    expect(saved[0].lockedOverrides).toEqual(lockedOverrides);
  });

  it('refuses a locked edit nobody asked for', async () => {
    const row = proposalRow();
    row.form_data.products.items.push({ ...row.form_data.products.items[0], id: 'prod-d4', name: 'Wall D' });
    const patch = (locked: unknown[]) => JSON.stringify({ replace: [], insert: [{ after: 'item-prod-c3', html: itemBlock('prod-d4') }], remove: [], locked });
    const sneaky = patch([{ name: 'terms', html: '<p>Net 30.</p>', reason }]);
    const { deps, saved } = fakeDeps({ row, kit: lockedKit, prev, replies: [sneaky, sneaky] });
    const res = await generate(req, deps);
    expect(res).toMatchObject({ status: 422 });
    expect(JSON.stringify(res)).toContain('only when the user asks');
    expect(saved).toHaveLength(0);
  });

  it.each([
    ['adds a number', '<p>Net 45. Late fee 1.5% per month.</p>', 'terms', /number/],
    ['spells out a new number', '<p>Net 30. Fifty percent due at drawings. Late fee 1.5% per month.</p>', 'terms', /fifty/],
    ['carries unsafe markup', '<p onclick="x()">Net 30.</p>', 'terms', /not allowed/],
    ['names a block the kit does not have', '<p>Hi</p>', 'warranty', /warranty/],
    ['uses a slot that does not exist', '<p>Net {{terms.days}}.</p>', 'terms', /terms\.days/],
  ])('refuses an edit that %s', async (_, html, name, why) => {
    const { deps, saved } = fakeDeps({ kit: lockedKit, prev, replies: [reply(html, name), reply(html, name)] });
    const res = await generate(ask, deps);
    expect(res).toMatchObject({ status: 422 });
    expect(JSON.stringify(res)).toMatch(why);
    expect(saved).toHaveLength(0);
  });
});
