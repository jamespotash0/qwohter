import { describe, expect, it } from 'vitest';
import { applyPatch, blockIds, needsModel } from '../../../supabase/functions/_shared/proposal-engine/patch.ts';
import { buildView } from '../../../supabase/functions/_shared/proposal-engine/view.ts';
import { orgRow, proposalRow } from './fixtures/proposal';

const tpl = `<style>p{margin:0}</style>
<header data-block="intro"><p>Hi</p></header>
<section data-block="item-a"><div><section><p>A</p></section></div></section>
<section data-block="item-b"><p>B</p></section>
<footer data-block="terms"><p>T</p></footer>`;

const empty = { replace: [], insert: [], remove: [] };

describe('blockIds', () => {
  it('lists top-level block ids in order, ignoring nested sections', () => {
    expect(blockIds(tpl)).toEqual(['intro', 'item-a', 'item-b', 'terms']);
  });
});

describe('applyPatch', () => {
  it('replaces exactly one block and leaves the rest byte-identical', () => {
    const out = applyPatch(tpl, { ...empty, replace: [{ id: 'item-b', html: '<section data-block="item-b"><p>B2</p></section>' }] });
    expect(out).toEqual({ template: tpl.replace('<p>B</p>', '<p>B2</p>') });
  });

  it('inserts after a block, or at the start when after is null', () => {
    const c = '<section data-block="item-c"><p>C</p></section>';
    const out = applyPatch(tpl, { ...empty, insert: [{ after: 'item-b', html: c }] });
    expect('template' in out && blockIds(out.template)).toEqual(['intro', 'item-a', 'item-b', 'item-c', 'terms']);
    const first = applyPatch(tpl, { ...empty, insert: [{ after: null, html: '<div data-block="logo"></div>' }] });
    expect('template' in first && blockIds(first.template)[0]).toBe('logo');
  });

  it('removes a block, including its nested sections', () => {
    const out = applyPatch(tpl, { ...empty, remove: ['item-a'] });
    expect('template' in out && blockIds(out.template)).toEqual(['intro', 'item-b', 'terms']);
    expect('template' in out && out.template.includes('<p>A</p>')).toBe(false);
  });

  it('rejects an unknown block id', () => {
    expect(applyPatch(tpl, { ...empty, replace: [{ id: 'nope', html: '<p data-block="nope"></p>' }] }))
      .toEqual({ error: expect.stringMatching(/unknown block "nope"/) });
    expect(applyPatch(tpl, { ...empty, remove: ['nope'] })).toEqual({ error: expect.stringMatching(/unknown block "nope"/) });
  });

  it('rejects inserting a block whose id already exists', () => {
    expect(applyPatch(tpl, { ...empty, insert: [{ after: 'intro', html: '<section data-block="item-b"></section>' }] }))
      .toEqual({ error: expect.stringMatching(/duplicate/) });
  });

  it('rejects replacement html that is not one block with the same id', () => {
    expect(applyPatch(tpl, { ...empty, replace: [{ id: 'item-b', html: '<section data-block="other"></section>' }] }))
      .toEqual({ error: expect.stringMatching(/item-b/) });
  });
});

describe('needsModel', () => {
  const base = buildView(proposalRow(), orgRow());
  const edited = (fn: (row: ReturnType<typeof proposalRow>) => void) => {
    const row = proposalRow();
    fn(row);
    return buildView(row, orgRow());
  };

  it('is true with no previous version', () => {
    expect(needsModel(null, base)).toBe(true);
  });

  it('is false for value-only changes', () => {
    expect(needsModel(base, edited((r) => { r.form_data.pricing.sections[0].lineItems[0].sellPrice = 1; }))).toBe(false);
    expect(needsModel(base, edited((r) => { r.form_data.info.clientName = 'Someone Else'; }))).toBe(false);
    expect(needsModel(base, edited((r) => { r.form_data.products.items[0].rawData.dimensions.width = `50'-0"`; }))).toBe(false);
  });

  it('is true when an item is added or removed', () => {
    expect(needsModel(base, edited((r) => { r.form_data.products.items.pop(); }))).toBe(true);
  });

  it('is true when STC goes from all-equal to differing', () => {
    expect(needsModel(base, edited((r) => { r.form_data.products.items[1].rawData.performanceRatings.stc = 52; }))).toBe(true);
  });

  it('is true when lead time phases or misc fields are added', () => {
    expect(needsModel(base, edited((r) => {
      r.form_data.leadTimes.sections[0].phases.push({ id: 'ph-x', phaseName: 'X', duration: '2', durationUnit: 'weeks', estCompletionDate: '' });
    }))).toBe(true);
    expect(needsModel(base, edited((r) => { r.form_data.miscellaneous.fields.push({ id: 'm2', label: 'Union', value: 'No' }); }))).toBe(true);
  });

  it('is true when tax appears or disappears, not when it changes', () => {
    const taxed = (tax: string) => ({ ...base, pricing: { ...base.pricing, tax } });
    expect(needsModel(taxed(''), taxed('$5.00'))).toBe(true);
    expect(needsModel(taxed('$5.00'), taxed(''))).toBe(true);
    expect(needsModel(taxed('$5.00'), taxed('$6.00'))).toBe(false);
  });
});
