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

  it('rejects script vectors the old pattern missed', () => {
    for (const bad of [
      '<img src=x/onerror=alert(1)>',
      '<p><a href="javascript&colon;alert(1)">x</a></p>',
      '<object data="//evil"></object>',
      '<embed src="//evil">',
      '<form action="//evil"></form>',
      '<base href="//evil">',
      '<link rel="stylesheet" href="//evil">',
      '<meta http-equiv="refresh" content="0;url=//evil">',
    ]) expectError(good + bad, /not allowed/);
  });

  it('rejects CSS that loads external resources', () => {
    expectError(good.replace('td { padding: 4px }', '@import "//evil.css";'), /CSS/);
    expectError(good.replace('<header data-block="intro">', '<header data-block="intro" style="background:url(//evil/x.png)">'), /CSS/);
  });

  it('requires quoted attribute values so a slot cannot break out', () => {
    expectError(good.replace('<p>We offer', '<p class={{items.p_7.name}}>We offer'), /quoted/);
  });

  it('rejects comments and ">" inside attribute values', () => {
    expectError(good + '<!-- <div> -->', /comment/i);
    expectError(good.replace('<header data-block="intro">', '<header class="x>y" data-block="intro">'), /attribute/);
  });

  it('rejects structure the section scanner cannot read', () => {
    expectError(good.replace('<p>{{items.p_9.name}} {{items.p_9.price}}</p>', '<p>{{items.p_9.name}} {{items.p_9.price}}'), /top level|close every element/);
    expectError(good.replace('<section data-block="item-p_9">', '<section data-block="wrap"><div data-block="item-p_9">').replace('{{items.p_9.price}}</p></section>', '{{items.p_9.price}}</p></div></section>'), /top level/);
  });

  it('allows CSS child selectors inside <style>', () => {
    expect(errorsFor(good.replace('td { padding: 4px }', 'td > p { margin: 0 }'))).toEqual([]);
  });

  it('does not count HTML entities as typed numbers', () => {
    expect(errorsFor(good.replace('Operable Walls.', 'Operable Walls &#8212; the client&#39;s choice.'))).toEqual([]);
  });

  it.each([
    ['&#36;&#53;'], ['&#x35;'], ['５'],
  ])('sees a number written as %s', (n) => expectError(good.replace('{{pricing.total}}', n), /Typed number/));

  it('sees numbers that CSS would print', () => {
    const css = (rule: string) => good.replace('td { padding: 4px }', rule);
    expectError(css('p::after { content: "$500" }'), /Typed number/);
    expectError(css('p::after { c\\6fntent: "\\35 00" }'), /Typed number/);
    expectError(css('p::after { content: attr(class) }'), /generated text/);
    expectError(css('p { counter-reset: x 50000 } p::after { content: counter(x) }'), /generated text/);
    expect(errorsFor(css('ol { counter-reset: n } li::before { counter-increment: n 1; content: "\\2022 " counter(n) }'))).toEqual([]);
  });

  it('allows only the company logo as an image', () => {
    for (const src of ['//evil.test/x.png', 'data:image/png;base64,AA', '{{items.p_7.name}}']) {
      expectError(good.replace('{{company.logo}}', src), /company\.logo/);
    }
  });

  it('keeps slots out of CSS, where a manufacturer\'s text could load something', () => {
    expectError(good.replace('td { padding: 4px }', 'td { color: {{items.p_7.name}} }'), /slot/i);
    expectError(good.replace('<header data-block="intro">', '<header data-block="intro" style="{{items.p_7.name}}">'), /slot/i);
  });

  it('rejects disguised external CSS', () => {
    for (const bad of ['background:u\\72l(//evil)', 'background:u&#114;l(//evil)', 'background:url&lpar;//evil)', "background:image-set('//evil' 1x)"]) {
      expectError(good.replace('<header data-block="intro">', `<header data-block="intro" style="${bad}">`), /CSS/);
    }
    expectError(good.replace('td { padding: 4px }</style>', '@import "//evil";</style >'), /<style>/);
  });

  it('does not accept locked text hidden in an attribute or a style', () => {
    expectError(good.replace('{{block:terms}}', '<p class="{{block:terms}}"></p>'), /terms.*exactly once/);
  });

  it('rejects a tag left open at the end, which the page around it would close', () => {
    expectError(`${good}<img src="//evil" `, /never closed/);
  });

  it('requires at least one block', () => {
    expectError(good.replace(/ data-block="[^"]+"/g, ''), /no data-block/);
  });
});
