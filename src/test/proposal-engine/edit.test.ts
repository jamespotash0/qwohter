import { describe, expect, it } from 'vitest';
import { applyTextEdit, decode, revertBlocks } from '../../../supabase/functions/_shared/proposal-engine/edit.ts';
import { generate } from '../../../supabase/functions/_shared/proposal-engine/generate.ts';
import { requestFrom } from '../../../supabase/functions/_shared/proposal-engine/quote-load.ts';
import type { EngineDeps, SavedVersion } from '../../../supabase/functions/_shared/proposal-engine/types.ts';
import { buildView } from '../../../supabase/functions/_shared/proposal-engine/view.ts';
import { orgRow, proposalRow } from './fixtures/proposal';

const T = [
  '<header data-block="intro"><p>Thank you &amp; welcome. <strong>Note:</strong> see below.</p></header>',
  '<section data-block="scope"><p>We supply {{item|a}} for {{job}}.</p></section>',
  '<section data-block="rows"><table><tr data-each="items"><td>Row {{item.name}}</td></tr></table></section>',
  '<footer data-block="end">{{pricing.total}}{{block:terms}}</footer>',
].join('\n');
const ok = (r: { template: string } | { error: string }) => { if ('error' in r) throw new Error(r.error); return r.template; };

describe('applyTextEdit', () => {
  it('changes only the text node that changed, escaped, keeping tags and entities elsewhere', () => {
    const out = ok(applyTextEdit(T, 'intro', [{ before: ' see below.', after: ' <see> the terms.' }]));
    expect(out).toContain('<p>Thank you &amp; welcome. <strong>Note:</strong> &lt;see&gt; the terms.</p>');
    expect(out.replace(/<header[\s\S]*?<\/header>/, '')).toBe(T.replace(/<header[\s\S]*?<\/header>/, ''));
  });

  it('matches text as the browser shows it', () => {
    expect(decode('a &amp; b &mdash; &#39;c&#x27;')).toBe("a & b — 'c'");
    expect(ok(applyTextEdit(T, 'intro', [{ before: 'Thank you & welcome. ', after: 'Welcome. ' }]))).toContain('<p>Welcome. <strong>');
  });

  it('leaves figures alone; the article before one prints with the words before it', () => {
    const out = ok(applyTextEdit(T, 'scope', [{ before: 'We supply a ', after: 'We install a ' }, { before: ' for ', after: ' at ' }]));
    expect(out).toContain('<p>We install {{item|a}} at {{job}}.</p>');
    expect(applyTextEdit(T, 'scope', [{ before: 'We supply an ', after: 'We supply ' }])).toMatchObject({ error: expect.stringMatching(/"a" or "an"/) });
  });

  it('turns typed line breaks and non-breaking spaces into spaces', () => {
    expect(ok(applyTextEdit(T, 'intro', [{ before: 'Note:', after: 'Please\nnote: ' }]))).toContain('<strong>Please note: </strong>');
  });

  it('refuses closing text, price rows, unknown parts and text it cannot find', () => {
    expect(applyTextEdit(T, 'end', [{ before: 'x', after: 'y' }])).toMatchObject({ error: expect.stringMatching(/Closing text/) });
    expect(applyTextEdit(T, 'rows', [{ before: 'Row ', after: 'Line ' }])).toMatchObject({ error: expect.stringMatching(/Rows/) });
    expect(applyTextEdit(T, 'gone', [{ before: 'x', after: 'y' }])).toMatchObject({ error: expect.stringMatching(/no longer/) });
    expect(applyTextEdit(T, 'intro', [{ before: 'Not there', after: 'y' }])).toMatchObject({ error: expect.stringMatching(/matched/) });
  });

  it('matches repeated text in order', () => {
    const t = '<p data-block="b">same <em>same</em> same</p>';
    expect(ok(applyTextEdit(t, 'b', [{ before: 'same', after: 'one' }, { before: ' same', after: ' three' }]))).toBe('<p data-block="b">same <em>one</em> three</p>');
  });
});

describe('revertBlocks', () => {
  const base = '<p data-block="a">A</p>\n<p data-block="b">B</p>\n<p data-block="c">C</p>';
  const now = '<p data-block="a">A2</p>\n<p data-block="c">C</p>\n<p data-block="d">D</p>';
  it('restores a changed part, removes an added one and puts a removed one back in place', () => {
    expect(ok(revertBlocks(now, base, ['a']))).toBe('<p data-block="a">A</p>\n<p data-block="c">C</p>\n<p data-block="d">D</p>');
    expect(ok(revertBlocks(now, base, ['d'])).trim()).toBe('<p data-block="a">A2</p>\n<p data-block="c">C</p>');
    expect(ok(revertBlocks(now, base, ['b']))).toBe('<p data-block="a">A2</p>\n<p data-block="b">B</p>\n<p data-block="c">C</p>\n<p data-block="d">D</p>');
    expect(ok(revertBlocks(now, base, ['a', 'b', 'd'])).trim()).toBe(base);
  });
});

describe('the request', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  it('takes one change at a time, well formed', () => {
    expect(requestFrom({ proposalId: id, edit: { blockId: 'intro', changes: [{ before: 'a', after: 'b' }] } })).toMatchObject({ edit: { blockId: 'intro' } });
    expect(requestFrom({ proposalId: id, revert: { renderId: id, blockIds: ['a'] } })).toMatchObject({ revert: { renderId: id, blockIds: ['a'] } });
    for (const bad of [
      { edit: { blockId: 'intro', changes: [] } }, { edit: { blockId: 'in tro', changes: [{ before: 'a', after: 'b' }] } },
      { edit: { blockId: 'intro', changes: [{ before: 'a', after: 'b' }] }, instruction: 'also this' },
      { revert: { renderId: 'nope', blockIds: ['a'] } }, { revert: { renderId: id, blockIds: [] } },
    ]) expect(requestFrom({ proposalId: id, ...bad })).toMatchObject({ status: 400 });
  });
});

describe('generate with a dealer edit', () => {
  const view = buildView(proposalRow(), orgRow());
  const template = `<header data-block="intro"><p>{{itemCount.words}} walls for you</p></header>\n${view.itemOrder.map((i) => `<section data-block="item-${i}"><p>{{items.${i}.name}} {{items.${i}.price}}</p></section>`).join('\n')}\n<footer data-block="end">{{pricing.total}}{{block:terms}}</footer>`;
  function deps(prevTemplate = template) {
    const saved: SavedVersion[] = [];
    const d = {
      loadProposal: async () => ({ orgId: 'org-1', view, logo: '' }),
      loadKit: async () => ({ rulesMd: '', locked: { terms: '<p>Terms</p>' } }),
      latestVersion: async () => ({ latest: { renderId: 'r2', version: 2, template: prevTemplate, view }, nextVersion: 3 }),
      loadRender: async (_: string, rid: string) => (rid === 'r1' ? { template, variationId: null } : null),
      saveVersion: async (v: SavedVersion) => { saved.push(v); return { id: `r${v.version}` }; },
      callModel: async () => { throw new Error('no model for an edit'); },
      currentVersionId: async () => null,
    } as unknown as EngineDeps;
    return { d, saved };
  }

  it('saves typed text as an edit, without the model', async () => {
    const { d, saved } = deps();
    const r = await generate({ proposalId: 'p', edit: { blockId: 'intro', changes: [{ before: ' walls for you', after: ' wall systems' }] } }, d);
    expect(r).toMatchObject({ status: 200, source: 'edit', renderId: 'r3' });
    expect(saved[0]!.template).toContain('{{itemCount.words}} wall systems</p>');
  });

  it('puts parts back from an earlier render', async () => {
    const { d, saved } = deps(template.replace('walls for you', 'walls, built for you'));
    expect(await generate({ proposalId: 'p', revert: { renderId: 'r1', blockIds: ['intro'] } }, d)).toMatchObject({ status: 200, source: 'edit' });
    expect(saved[0]!.template).toBe(template);
    expect(await generate({ proposalId: 'p', revert: { renderId: 'r9', blockIds: ['intro'] } }, d)).toMatchObject({ status: 404 });
  });
});
