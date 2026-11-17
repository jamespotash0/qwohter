import { describe, expect, it } from 'vitest';
import { validate } from '../../../supabase/functions/_shared/proposal-engine/validate.ts';

const view = {
  itemOrder: ['p_7', 'p_9'],
  items: {
    p_7: { name: 'Wall A', price: '$55,524.00', width: `48'-2"` },
    p_9: { name: 'Wall B', price: '$38,750.00', width: `32'-0"` },
  },
  itemCount: { words: 'TWO (2)' },
  pricing: { total: '$100,374.00' },
  company: { logo: 'data:image/svg+xml,x' },
};
const locked = { terms: '<p>Terms</p>', acceptance: '<p>Accept</p>' };

const good = `<style>td { padding: 4px }</style>
<header data-block="intro"><img src="{{company.logo}}"><p>We offer {{itemCount.words}} Operable Walls.</p></header>
<section data-block="item-p_7"><p>{{items.p_7.name}} {{items.p_7.width}} {{items.p_7.price}}</p></section>
<section data-block="item-p_9"><p>{{items.p_9.name}} {{items.p_9.price}}</p></section>
<section data-block="totals"><p>Total {{pricing.total}}</p>{{block:terms}}{{block:acceptance}}</section>`;

const errorsFor = (tpl: string) => validate(tpl, view as never, locked);
const expectError = (tpl: string, re: RegExp) => expect(errorsFor(tpl).some((e) => re.test(e)), errorsFor(tpl).join('\n')).toBe(true);

describe('validate', () => {
  it('accepts a template that follows the contract', () => {
    expect(errorsFor(good)).toEqual([]);
  });

  it('rejects a number typed into text', () => {
    expectError(good.replace('{{pricing.total}}', '$100,374.00'), /Typed number/);
  });

  it('rejects a template missing an item', () => {
    expectError(good.replace('{{items.p_9.name}} {{items.p_9.price}}', ''), /Wall B.*missing/);
  });

  it('requires each locked block exactly once', () => {
    expectError(good.replace('{{block:terms}}', ''), /terms.*exactly once/);
    expectError(good.replace('{{block:acceptance}}', '{{block:acceptance}}{{block:acceptance}}'), /acceptance.*found 2/);
  });

  it('rejects unknown locked blocks', () => {
    expectError(good + '{{block:warranty}}', /Unknown locked block.*warranty/);
  });

  it('rejects slots that do not resolve to a single value', () => {
    expectError(good.replace('{{pricing.total}}', '{{pricing.grand}}'), /pricing\.grand.*does not exist/);
    expectError(good.replace('{{items.p_7.price}}', '{{items.p_7}}'), /items\.p_7.*not a single value/);
  });

  it('rejects unknown filters', () => {
    expectError(good.replace('{{items.p_7.price}}', '{{items.p_7.price|bogus}}'), /unknown filter/);
  });

  it('rejects scripts and event handlers', () => {
    expectError(good + '<img src=x onerror="alert(1)">', /Scripts/);
    expectError(good + '<script>x</script>', /Scripts/);
  });

  it('rejects duplicate block ids', () => {
    expectError(good.replace('data-block="totals"', 'data-block="intro"'), /duplicate block id "intro"/);
  });

  it('requires a block per item', () => {
    expectError(good.replace('data-block="item-p_9"', 'data-block="second"'), /block "item-p_9" is missing/);
  });

  it('requires at least one block', () => {
    expectError(good.replace(/ data-block="[^"]+"/g, ''), /no data-block/);
  });
});
