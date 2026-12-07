import { describe, expect, it } from 'vitest';
import { renderQuote, visibleText } from '../../../supabase/functions/_shared/proposal-engine/repeat.ts';
import { cleanTemplate } from '../../../supabase/functions/_shared/proposal-engine/quote-css.ts';
import { validateQuote } from '../../../supabase/functions/_shared/proposal-engine/quote-validate.ts';
import { CLOSING, INTRO, ITEMS, LOCKED, PRICING, TEMPLATE, line, markup, quoteView, tax } from './fixtures/quote';

const A = line('a', 'v1', { description: 'Oak door', tag: 'D-1' });
const B = line('b', 'v1', { description: 'Steel frame' });
const view = quoteView([A, B], [markup(30), { type: 'labor', crew: 1, ratePerDayCents: 50_000, days: 1 }, tax]);
const errors = (t: string, v = view) => validateQuote(t, v, LOCKED);
const swap = (a: string, b: string) => { expect(TEMPLATE).toContain(a); return TEMPLATE.replace(a, b); };
const refused = (t: string, why: RegExp) => expect(errors(t).join('\n')).toMatch(why);
const text = (v = view, t = TEMPLATE) => visibleText(renderQuote(t, v, LOCKED));

describe('expanding a quote template', () => {
  it('writes every item and every price row, in order, with code\'s labels', () => {
    expect(errors(TEMPLATE)).toEqual([]);
    expect(text()).toBe('Thank you for the opportunity. Product Qty Price Oak door Tag D-1 1 $1,300.00 Steel frame 1 $1,300.00 '
      + 'Base bid $2,600.00 Installation $500.00 Subtotal $3,100.00 Tax $260.00 Total $3,360.00 Terms');
  });

  it('marks each price row for styling and leaves no template attributes behind', () => {
    const html = renderQuote(TEMPLATE, view, LOCKED);
    expect([...html.matchAll(/data-kind="(\w+)"/g)].map((m) => m[1])).toEqual(['section', 'section', 'subtotal', 'tax', 'total']);
    expect(html).not.toMatch(/data-(each|if)/);
    expect([...html.matchAll(/data-block="(\w+)"/g)].map((m) => m[1])).toEqual(['styles', 'intro', 'items', 'pricing', 'closing']);
  });

  it('has no subtotal or tax row without tax, and no price column when products are one total', () => {
    const folded = quoteView([A, line('t', 'v1', { description: 'Sales tax', partNumber: null, category: 'tax' })]);
    expect(folded.pricing.itemPrices).toBe('');
    expect(text(folded)).toBe('Thank you for the opportunity. Product Qty Oak door Tag D-1 1 Base bid $2,300.00 Total $2,300.00 Terms');
  });

  it('leaves the products block out when there are none', () => {
    const none = quoteView([], [{ type: 'fixed_line', label: 'Service call', sellCents: 5_000 }]);
    expect(errors(TEMPLATE, none)).toEqual([]);
    expect(text(none)).toBe('Thank you for the opportunity. Service call $50.00 Total $50.00 Terms');
  });

  it('never reads a value as markup or as a slot', () => {
    const odd = quoteView([line('a', 'v1', { description: '<tr data-each="items"> {{pricing.total}} {{block:terms}} "x>y"', tag: '</td></table>' })]);
    expect(errors(TEMPLATE, odd)).toEqual([]);
    expect(text(odd)).toContain('<tr data-each="items"> {{pricing.total}} {{block:terms}} "x>y" Tag </td></table>');
  });

  it('gives a nameless line a name, so no row is blank', () => {
    expect(quoteView([line('a', 'v1', { description: ' ', partNumber: 'PN-9' })]).items.a!.name).toBe('PN-9');
    expect(quoteView([line('a', 'v1', { description: '', partNumber: null })]).items.a!.name).toBe('Item');
  });
});

describe('markup it can\'t be sure of is refused', () => {
  it.each([
    ['a ">" in an attribute', '<header data-block="intro">', '<header data-block="intro" class="a>b">', /near/],
    ['data-each inside another attribute', '<header data-block="intro">', '<header data-block="intro" class=\'data-each="items"\'>', /data-each/],
    ['a comment', '<p>Thank', '<!-- x --><p>Thank', /near/],
    ['a self-closed element', '<p>Thank', '<div/><p>Thank', /self-clos/],
    ['an unclosed element', 'opportunity.</p>', 'opportunity.', /close/],
    ['crossed elements', 'Thank you', '<b><i>Thank</b></i> you', /close/],
    ['an unquoted attribute', '<p>Thank', '<p class=x>Thank', /near/],
    ['the same attribute twice', '<p>Thank', '<p class="a" class="b">Thank', /twice/],
    ['text straight in a table', '<tbody><tr data-each="items">', '<tbody>Hello<tr data-each="items">', /text/],
    ['a block inside a paragraph', '<p>Thank you', '<p><div>x</div>Thank you', /<p>/],
    ['a row outside a table', '<p>Thank', '<tr><td>x</td></tr><p>Thank', /<tr>/],
    ['locked text inside a paragraph', '{{block:terms}}', '<p>{{block:terms}}</p>', /block:terms/],
    ['a broken slot', 'Thank you', '{{#each items}} Thank you', /\{\{/],
    ['an unknown entity', 'Thank you', '&frac12; Thank you', /frac12/],
    ['an invisible character', 'Thank you', 'Tha&#8203;nk you', /invisible/],
    ['a script', '<p>Thank', '<script>x</script><p>Thank', /not allowed/],
    ['another image', 'src="{{company.logo}}"', 'src="//evil.test/a.png"', /company\.logo/],
    ['a size that pushes text away', '<td>{{item.quantity}}', '<td width="9000">{{item.quantity}}', /too large/],
    ['an entity without its semicolon', 'Thank you', '&frac12 Thank you', /frac12/],
    ['a slot in a class', '<p>Thank', '<p class="{{company.name}}">Thank', /slot/i],
  ])('%s', (_, a, b, why) => refused(swap(a, b), why));
});

describe('repeats', () => {
  const row = '<tr data-each="pricing"><td>{{row.label}}</td><td>{{row.amount}}</td></tr>';
  it.each([
    ['no item repeat', ITEMS, '', /items/],
    ['no price repeat', PRICING, '', /pricing/],
    ['two of one', PRICING, PRICING + PRICING.replace('"pricing"', '"more"'), /exactly one/],
    ['a repeat in a repeat', '{{item.quantity}}', '<div data-each="pricing">{{row.label}}{{row.amount}}</div>', /nest|exactly one/],
    ['data-if on the repeated element', 'data-each="items"', 'data-each="items" data-if="item.tag"', /data-if/],
    ['data-if around a repeat', '<section data-block="pricing">', '<section data-block="pricing" data-if="terms.depositPct">', /data-if/],
    ['data-if around the name', '<td>{{item.name}} ', '<td><b data-if="item.tag">{{item.name}}</b> ', /item\.name/],
    ['the name twice', '{{item.name}}', '{{item.name}} {{item.name}}', /item\.name/],
    ['no amount', '{{row.amount}}', '', /row\.amount/],
    ['the amount before its label', row, '<tr data-each="pricing"><td>{{row.amount}}</td><td>{{row.label}}</td></tr>', /row\.label/],
    ['words of its own on a price row', '{{row.label}}', '{{row.label}} (waived)', /price row/],
    ['a repeated column', '<tr data-each="items"><td>', '<tr><td data-each="items">', /data-each/],
    ['a repeat in a heading that prints on every page', ITEMS, ITEMS.replace('<tbody><tr data-each', '<tfoot><tr data-each').replace('</tbody>', '</tfoot>'), /thead|tfoot/],
    ['a cell that comes and goes by item', '<td>{{item.quantity}}</td>', '<td data-if="item.tag">{{item.tag}}</td>', /cell/],
    ['columns that don\'t line up', '<th data-if="pricing.itemPrices">Price</th>', '', /columns/],
    ['the repeat as its own block', ITEMS, '<div data-block="items" data-each="items">{{item.name}}</div>', /inside/],
    ['the block under another name', 'data-block="pricing"', 'data-block="totals"', /pricing/],
  ])('refuses %s', (_, a, b, why) => refused(swap(a, b), why));

  it.each(['{{items.a.price}}', '{{pricing.sections.products.total}}', '{{pricing.subtotal}}', '{{pricing.tax}}', '{{pricing.rows}}', '{{item.name}}', '{{row.amount}}', '{{constructor.name}}', '{{misc.x.value}}', '{{info.estimatedDueDate}}'])(
    'refuses %s in prose', (slot) => refused(swap('Thank you', `${slot} Thank you`), /not a slot|only inside/));
  it('allows the total in prose', () => expect(errors(swap('Thank you', 'Our price is {{pricing.total}}. Thank you'))).toEqual([]));
});

describe('values that may be empty', () => {
  it('must sit inside a matching data-if', () => {
    refused(swap('<p data-if="terms.depositPct">', '<p>'), /terms\.depositPct.*data-if/);
    refused(swap('<span data-if="item.tag">Tag {{item.tag}}</span>', 'Tag {{item.tag}}'), /item\.tag.*data-if/);
    refused(swap('<p data-if="terms.depositPct">', '<p data-if="terms.paymentTerms">'), /data-if/);
  });
  it('shows or leaves out the whole phrase', () => {
    expect(text(quoteView([A], [markup(30)], { depositPct: 50 }))).toContain('A deposit of 50% ($650.00) is due.');
    expect(text()).not.toContain('deposit');
  });
  it('refuses an unknown condition and hidden closing text', () => {
    refused(swap('data-if="terms.depositPct"', 'data-if="terms.x"'), /terms\.x/);
    refused(swap('<section data-block="closing">', '<section data-block="closing" data-if="terms.depositPct">'), /block:terms/);
  });
});

describe('styles', () => {
  const css = (rule: string) => [`<style data-block="styles">${rule}</style>`, INTRO, ITEMS, PRICING, CLOSING].join('\n');
  it.each([
    'tr{display:none}', 'tr{visibility:hidden}', 'tr{opacity:0}', 'td{font-size:0}', 'td{font-size:1px}', 'td{color:#fff}', 'td{color:transparent}', 'td{color:rgba(0,0,0,0)}',
    'td{background:#000}', 'tr{position:absolute;left:-999px}', 'tr{margin-left:9000px}', 'td{margin:-50px}', 'td{text-indent:-999px}', 'tr{transform:scale(0)}', 'div{height:0;overflow:hidden}',
    'td{line-height:0}', 'td{letter-spacing:-9px}', 'p::after{content:"500"}', 'td{d\\69splay:none}', '@media print{tr{display:none}}', 'table{color:#222;tr{display:none}}', 'td{background:url(//evil)}', '@import "//evil";', 'table{display:flex}', 'td{text-decoration:line-through}',
  ])('refuses %s', (rule) => refused(css(rule), /CSS/));
  it('refuses them in a style attribute too', () => refused(swap('<p>Thank', '<p style="display:none">Thank'), /CSS/));

  it('drops what it doesn\'t support, but not an attempt to hide', () => {
    const t = cleanTemplate(css('/* x */ @page{margin:1in} h1{font-size:20px;position:relative;color:#1a2b3c !important} th{background:#123;color:white} td{white-space:nowrap}'));
    expect(errors(t)).toEqual([]);
    expect(t).toContain('h1{font-size:20px;color:#1a2b3c}');
    expect(cleanTemplate(t)).toBe(t);
    refused(cleanTemplate(css('tr{display:none}')), /CSS/);
  });
  it('keeps ordinary styling', () => {
    const t = css('body{font-family:Arial,\'Open Sans\',sans-serif;font-size:13px;line-height:1.4;color:#222}table{width:100%;border-collapse:collapse}td,th{border:1px solid #bbb;padding:5px 8px;text-align:left}tr[data-kind="total"] td{font-weight:bold;background:#f3f3f3}header img{max-height:60px}ul > li:first-child{margin:0 0 4px}');
    expect(errors(t)).toEqual([]);
    expect(cleanTemplate(t)).toBe(t);
  });
});

describe('numbers in prose', () => {
  const say = (words: string) => swap('Thank you for the opportunity.', words);
  it.each([
    'Our price is one thousand four hundred dollars.', 'A two-year warranty.', 'Valid ninety days.', 'Half is due now.', 'A quarter up front.', 'Ten percent off.', 'Dozens of doors.', 'Within one year.', 'In one business day.',
    'One dollar.', 'One unit.', 'A <b>thi</b>rty day term.', '&#53; doors', '&#x35; doors', '５ doors', 'Ⅳ doors', '½ off', '④', 'th<span data-if="company.fax">{{company.fax}}</span>irty days', 'FIFTY',
  ])('refuses "%s"', (words) => refused(say(words), /number/i));
  it('refuses them in the logo\'s text', () => refused(swap('alt="{{company.name}}"', 'alt="Fifty off"'), /number/i));
  it.each(['One team handles it all.', 'We are the one to call.', 'Someone will attend.', 'Our tenured crew.', 'We often work weekends.', 'Terms & Conditions, R&D &amp; more.'])('allows "%s"', (words) => expect(errors(say(words))).toEqual([]));
});

it('checks a 200-line quote quickly', () => {
  const v = quoteView(Array.from({ length: 200 }, (_, i) => line(`i${i}`, 'v1', { description: `Panel type ${i}` })));
  const start = performance.now();
  expect(errors(TEMPLATE, v)).toEqual([]);
  expect(performance.now() - start).toBeLessThan(500);
  expect(text(v).match(/Panel type \d+/g)).toHaveLength(200);
});
