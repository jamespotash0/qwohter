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
    expect(text()).toBe('Thank you for the opportunity. Item Qty Price Oak door Tag D-1 1 $1,300.00 Steel frame 1 $1,300.00 '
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
    expect(text(folded)).toBe('Thank you for the opportunity. Item Qty Oak door Tag D-1 1 Base bid $2,300.00 Total $2,300.00 Terms');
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
    ['data-if around a repeat', '<section data-block="pricing">', '<section data-block="pricing" data-if="terms.summary">', /data-if/],
    ['data-if around the name', '<td>{{item.name}} ', '<td><b data-if="item.tag">{{item.name}}</b> ', /item\.name/],
    ['the name twice', '{{item.name}}', '{{item.name}} {{item.name}}', /item\.name/],
    ['no amount', '{{row.amount}}', '', /row\.amount/],
    ['the amount before its label', row, '<tr data-each="pricing"><td>{{row.amount}}</td><td>{{row.label}}</td></tr>', /row\.label/],
    ['words of its own on a price row', '{{row.label}}', '{{row.label}} (waived)', /price row/],
    ['a repeated column', '<tr data-each="items"><td>', '<tr><td data-each="items">', /data-each/],
    ['a repeat in a heading that prints on every page', ITEMS, ITEMS.replace('<tbody><tr data-each', '<tfoot><tr data-each').replace('</tbody>', '</tfoot>'), /thead|tfoot/],
    ['a cell that comes and goes by item', '<td>{{item.quantity}}</td>', '<td data-if="item.tag">{{item.tag}}</td>', /cell/],
    ['a heading that goes with something else', '<th data-if="pricing.itemPrices">', '<th data-if="company.fax">', /heading/],
    ['a heading emptied by something else', '<th>{{label.quantity}}</th>', '<th><span data-if="company.fax">{{label.quantity}}</span></th>', /heading/],
    ['a heading row that comes and goes', '<thead>', '<thead data-if="company.fax">', /heading/],
    ['columns that don\'t line up', '<th data-if="pricing.itemPrices">{{label.price}}</th>', '', /columns/],
    ['the repeat as its own block', ITEMS, '<div data-block="items" data-each="items">{{item.name}}</div>', /inside/],
    ['the block under another name', 'data-block="pricing"', 'data-block="totals"', /pricing/],
  ])('refuses %s', (_, a, b, why) => refused(swap(a, b), why));

  it.each(['{{items.a.price}}', '{{pricing.sections.products.total}}', '{{pricing.subtotal}}', '{{pricing.tax}}', '{{pricing.rows}}', '{{item.name}}', '{{row.amount}}', '{{constructor.name}}', '{{misc.x.value}}', '{{info.estimatedDueDate}}', '{{pricing.total}}', '{{pricing.itemPrices}}', '{{terms.depositAmount}}',
    '{{terms.balanceAmount}}', '{{terms.depositPct}}', '{{terms.validityDays}}', '{{terms.paymentTerms}}', '{{proposal.validUntil}}', '{{itemCount.words}}', '{{label.price}}'])(
    'refuses %s in prose', (slot) => refused(swap('Thank you', `${slot} Thank you`), /not a slot|only inside/));
});

describe('the words beside an amount', () => {
  const five = quoteView([line('a', 'v1', { description: 'Oak door', quantity: 5 })]);
  const why = (a: string, b: string) => validateQuote(swap(a, b), five, LOCKED).join('\n');
  it.each([
    ['"Unit price" over a line total', '{{label.price}}', 'Unit price', /heading/i],
    ['a typed word beside a code heading', '{{label.price}}', 'Unit {{label.price}}', /heading/i],
    ['"Unit price" typed in the row', '{{item.price}}</td>', 'Unit price {{item.price}}</td>', /item\.price.*alone/],
    ['a price per unit', '{{item.price}}</td>', '{{item.price}}/{{item.unit}}</td>', /item\.price.*alone/],
    ['a price times a quantity', '{{item.price}}</td>', '{{item.price}} × {{item.quantity}}</td>', /alone/],
    ['a claim in the product cell', '<td>{{item.name}} ', '<td>{{item.name}} <b>price each</b> ', /price/],
    ['a price with a unit beside it', '{{item.price}}</td>', '{{item.price}} <span data-if="item.unit">{{item.unit}}</span></td>', /item\.price.*alone/],
    ['the price twice', '{{item.price}}</td>', '{{item.price}} {{item.price}}</td>', /item\.price.*alone/],
    ['the unit in a cell of its own', '<th>{{label.quantity}}</th>', '<th>{{label.quantity}}</th><th></th>', /heading row has/],
    ['headings over each other\'s columns', '<th>{{label.item}}</th><th>{{label.quantity}}</th>', '<th>{{label.quantity}}</th><th>{{label.item}}</th>', /not over/],
    ['a heading that stays when its column goes', '<th data-if="pricing.itemPrices">', '<th>', /same data-if/],
    ['a wide heading', '<th>{{label.quantity}}</th>', '<th colspan="2">{{label.quantity}}</th>', /colspan/],
    ['a second heading row', '</tr></thead>', '</tr><tr><th></th><th></th><th></th></tr></thead>', /one heading row/],
    ['headings in a table of their own', '<section data-block="items">', '<section data-block="items"><table><tr><th>{{label.price}}</th><th>{{label.item}}</th></tr></table>', /same table/],
    ['the unit away from its quantity', '<span data-if="item.tag">', '<span data-if="item.unit">{{item.unit}}</span><span data-if="item.tag">', /item\.unit/],
    ['swapped headings', '<th>{{label.quantity}}</th><th data-if="pricing.itemPrices">{{label.price}}</th>', '<th>{{label.price}}</th><th data-if="pricing.itemPrices">{{label.quantity}}</th>', /heading/i],
    ['the job\'s total in a product row', '{{item.price}}</td>', '{{pricing.total}}</td>', /pricing\.total/],
    ['another document value in a product row', '<td>{{item.name}} ', '<td>{{item.name}} {{proposal.number}} ', /proposal\.number/],
    ['a typed heading on the price table', '<section data-block="pricing"><table>', '<section data-block="pricing"><table><thead><tr><th>Item</th><th>Per month</th></tr></thead>', /heading/i],
    ['"Total" beside the balance', '<p data-if="terms.summary">{{terms.summary}}</p>', '<p data-if="terms.summary">Total: {{terms.summary}}</p>', /terms\.summary.*alone/],
    ['a filter that makes money months', '{{item.price}}</td>', '{{item.price|count:month}}</td>', /filter/],
    ['a filter in prose', 'Thank you', '{{company.name|a}} Thank you', /filter/],
    ['"Unit prices" above the table', '<section data-block="items">', '<section data-block="items"><h2>Unit prices</h2>', /price/i],
  ])('can\'t be %s', (_, a, b, want) => expect(why(a, b)).toMatch(want));

  it('can\'t lose the price column to some other value', () => {
    const t = TEMPLATE.replace('<th data-if="pricing.itemPrices">', '<th data-if="company.fax">').replace('<td data-if="pricing.itemPrices">{{item.price}}</td>', '<td data-if="company.fax"><span data-if="item.price">{{item.price}}</span></td>');
    refused(t, /only the price column/);
  });
  it('keeps a unit in the quantity\'s cell', () => {
    refused(TEMPLATE.replace('<th>{{label.quantity}}</th>', '<th>{{label.quantity}}</th><th></th>').replace('<td>{{item.quantity}}</td>', '<td>{{item.quantity}}</td><td><span data-if="item.unit">{{item.unit}}</span></td>'), /item\.unit/);
  });
  it('lets a price table use code\'s headings', () => {
    const t = swap('<section data-block="pricing"><table>', '<section data-block="pricing"><h2>Pricing</h2><table><thead><tr><th>{{label.description}}</th><th>{{label.amount}}</th></tr></thead>');
    expect(errors(t)).toEqual([]);
    expect(text(view, t)).toContain('Pricing Description Amount Base bid $2,600.00');
  });
  it('lets a row name its maker, part, tag and options, with the unit beside the quantity', () => {
    const t = swap('<td>{{item.name}} ', '<td>{{item.name}} <span data-if="item.manufacturer"><br>Manufacturer: {{item.manufacturer}}</span><span data-if="item.model">Part no. {{item.model}}</span><span data-if="item.options"><br>Options: {{item.options}}</span> ')
      .replace('<td>{{item.quantity}}</td>', '<td>{{item.quantity}} <span data-if="item.unit">{{item.unit}}</span></td>');
    expect(errors(t)).toEqual([]);
  });
});

describe('the terms sentence', () => {
  const summary = (terms: object) => quoteView([A], [markup(30)], terms).terms.summary;
  it('is written by code from what is set', () => {
    expect(summary({ depositPct: 50, validityDays: 30, paymentTerms: 'Net 30.' })).toBe('The deposit is 50% ($650.00) and the balance is $650.00; payment terms: Net 30. This proposal is valid for 30 days, until Jan 5, 2027.');
    expect(summary({ paymentTerms: 'Net 30' })).toBe('Payment terms: Net 30.');
    expect(summary({ validityDays: 1 })).toBe('This proposal is valid for 1 day, until Dec 7, 2026.');
    expect(summary({ depositPct: 100 })).toBe('The deposit is 100% ($1,300.00).');
    expect(summary({ depositPct: 0 })).toBe('');
    expect(summary({})).toBe('');
  });
  it('shows once, or not at all', () => {
    expect(text(quoteView([A], [markup(30)], { depositPct: 50 }))).toContain('The deposit is 50% ($650.00) and the balance is $650.00. Terms');
    expect(text()).not.toContain('deposit');
    refused(swap('{{terms.summary}}</p>', '{{terms.summary}}</p><p data-if="terms.summary">{{terms.summary}}</p>'), /once/);
  });
});

describe('values that may be empty', () => {
  it('must sit inside a matching data-if', () => {
    refused(swap('<p data-if="terms.summary">', '<p>'), /terms\.summary.*data-if/);
    refused(swap('<span data-if="item.tag">Tag {{item.tag}}</span>', 'Tag {{item.tag}}'), /item\.tag.*data-if/);
    refused(swap('<p data-if="terms.summary">', '<p data-if="info.clientName">'), /data-if/);
  });
  it('refuses an unknown condition and hidden closing text', () => {
    refused(swap('data-if="terms.summary"', 'data-if="terms.x"'), /terms\.x/);
    refused(swap('<section data-block="closing">', '<section data-block="closing" data-if="terms.summary">'), /block:terms/);
  });

  const C = line('c', 'v1', { description: 'Plain panel', manufacturer: null, partNumber: null });
  it('leaves no blank line, however the breaks were written', () => {
    const t = swap('<td>{{item.name}} <span data-if="item.tag">Tag {{item.tag}}</span></td>',
      '<td><b>{{item.name}}</b>\n<br><span data-if="item.manufacturer">{{item.manufacturer}}</span>\n<br><span><i data-if="item.options">{{item.options}}</i></span>\n<br><span data-if="item.tag">Tag {{item.tag}}</span><p><span data-if="item.model">{{item.model}}</span></p></td>');
    expect(errors(t)).toEqual([]);
    const html = renderQuote(t, quoteView([C, line('d', 'v1', { description: 'Full', options: ['Red'], manufacturer: null, partNumber: null, tag: 'T' })]), LOCKED);
    expect(html).toContain('<td><b><span class="f">Plain panel</span></b></td>');
    expect(html.replace(/\s+/g, ' ')).toContain('<span class="f">Full</span></b> <br><span><i><span class="f">Red</span></i></span> <br><span>Tag <span class="f">T</span></span></td>');
  });
  it('leaves no heading over nothing', () => {
    const t = swap('<section data-block="closing">', '<section data-block="payment"><h2>Payment</h2><p data-if="terms.summary">{{terms.summary}}</p></section><section data-block="closing">').replace('<p data-if="terms.summary">{{terms.summary}}</p>{{block', '{{block');
    expect(errors(t)).toEqual([]);
    expect(text(view, t)).not.toContain('Payment');
    expect(text(quoteView([A], [markup(30)], { paymentTerms: 'Net 30' }), t)).toContain('Payment Payment terms: Net 30.');
  });
});

describe('alignment', () => {
  it('puts numbers and their headings on the same side, whatever the template says', () => {
    const t = swap('<td>{{item.quantity}}</td>', '<td align="center" style="text-align:left">{{item.quantity}}</td>');
    const html = renderQuote(t, view, LOCKED);
    const right = 'style="text-align:right !important"';
    expect(html).toContain(`<th ${right}><span class="f">Qty</span></th><th ${right}><span class="f">Price</span></th>`);
    expect(html).toContain('<td style="text-align:left;text-align:right !important"><span class="f">1</span></td>');
    expect(html).toContain(`<td ${right}><span class="f">$3,360.00</span></td>`);
    expect(html).toContain('<th style="text-align:left !important"><span class="f">Item</span></th>');
  });

  const left = 'style="text-align:left !important"';
  it('leaves a cell that also holds words on the left, and its heading with it, whichever value that names', () => {
    for (const [label, words] of [['item', 'Item'], ['quantity', 'Qty']]) {
      const t = swap(ITEMS, `<section data-block="items"><table><thead><tr><th>{{label.${label}}}</th></tr></thead><tbody><tr data-each="items"><td><p>{{item.name}}</p><p>{{item.quantity}} <span data-if="item.unit">{{item.unit}}</span></p></td></tr></tbody></table></section>`);
      expect(errors(t)).toEqual([]);
      const html = renderQuote(t, view, LOCKED);
      expect(html).toContain(`<th ${left}><span class="f">${words}</span></th>`);
      expect(html).toContain('<td><p><span class="f">Oak door</span></p>');
    }
  });

  it('keeps a quantity with its unit on the right, like its heading', () => {
    const html = renderQuote(swap('<td>{{item.quantity}}</td>', '<td><p>{{item.quantity}} <span data-if="item.unit">{{item.unit}}</span></p></td>'), view, LOCKED);
    expect(html).toContain('<td style="text-align:right !important"><p><span class="f">1</span>');
    expect(html).toContain('<th style="text-align:right !important"><span class="f">Qty</span></th>');
  });

  it('reads a price row stacked in one cell from the left, heading included', () => {
    const t = swap(PRICING, '<section data-block="pricing"><table><thead><tr><th>{{label.amount}}</th></tr></thead><tbody><tr data-each="pricing"><td><p>{{row.label}}</p><p>{{row.amount}}</p></td></tr></tbody></table></section>');
    expect(errors(t)).toEqual([]);
    const html = renderQuote(t, view, LOCKED);
    expect(html).toContain(`<th ${left}><span class="f">Amount</span></th>`);
    expect(html).toContain('<td><p><span class="f">Total</span></p>');
  });
});

describe('banners', () => {
  const band = (attrs: string, inner = '<h1>Proposal</h1><p>{{company.name}}</p>') => swap('<header data-block="intro">', `<header data-block="top" ${attrs}>${inner}</header><header data-block="intro">`);
  it('gets its colours from code, over anything the template says', () => {
    const t = band('data-band="#123456"', '<img src="{{company.logo}}"><h1 class="x">Proposal</h1>').replace('td{padding:4px}', '.x{color:#222}.f{color:#333}span{color:#222}');
    expect(errors(t)).toEqual([]);
    const html = renderQuote(t, view, LOCKED);
    expect(html).toContain('<header data-block="top" data-band="#123456">');
    expect(html).toContain('[data-band],[data-band] *{color:#fff !important;background:transparent !important}');
    expect(html).toContain('[data-band="#123456"]{background:#123456 !important}');
    // Its white edge stays inside its cell, or it would cover the words beside it.
    expect(html).toMatch(/\[data-band\] img\{background:#fff !important;[^}]*box-sizing:border-box !important;max-width:100% !important;min-width:48px !important/);
    expect(renderQuote(TEMPLATE, view, LOCKED)).not.toContain('data-band');
  });
  it.each([
    ['too light for white text', band('data-band="#6f7f8f"'), /4\.5/], ['not a plain colour', band('data-band="red"'), /rrggbb/], ['a colour that closes the style', band('data-band="#12345}"'), /rrggbb/],
    ['not at the top level', band('', '<div data-band="#123456">x</div>'), /top-level/], ['one in another', band('data-band="#123456"', '<div data-band="#123456">x</div>'), /top-level/],
    ['around locked text', swap('<section data-block="closing">', '<section data-block="closing" data-band="#123456">'), /band/], ['around a repeat', swap('<section data-block="pricing">', '<section data-block="pricing" data-band="#123456">'), /band/],
  ])('is refused when %s', (_, t, want) => refused(t, want));
  it('can\'t be overruled: !important is never the template\'s', () => {
    const t = TEMPLATE.replace('td{padding:4px}', 'td{color:#222 !important}');
    refused(t, /CSS/);
    expect(cleanTemplate(t)).toContain('td{color:#222}');
    refused(swap('<p>Thank', '<p style="color:#222!important">Thank'), /CSS/);
  });
});

describe('claims in prose', () => {
  const say = (words: string) => swap('Thank you for the opportunity.', words);
  it.each([
    'Installation is by others.', 'Prices do not include sales tax.', 'Taxes are extra.', 'Freight to the site.', 'Shipping is on us.', 'Delivery at no charge.', 'A special discount.', 'Installation is free.', 'Everything is included.',
    'Electrical work is excluded.', 'Painting by owner.', 'A complimentary visit.', 'At no additional cost.', 'Total before tax', 'No deposit needed.', 'The balance is due later.', 'Fees are waived.', 'Done in a few weeks.', 'A monthly visit.', 'Same-day service.',
    'Priced per unit.', 'in<b>clu</b>ded', 'TAX-EXEMPT',
  ])('refuses "%s"', (words) => refused(say(words), /prose|number/i));
  it.each(['We will furnish and install the products below.', 'Please feel free to call us.', 'Quality products, freely chosen.', 'We look forward to working with you today.', 'Pricing', 'Taxonomy'])('allows "%s"', (words) => expect(errors(say(words))).toEqual([]));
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
    'One dollar.', 'One unit.', 'A <b>thi</b>rty day term.', '&#53; doors', '&#x35; doors', '５ doors', 'Ⅳ doors', '½ off', '④', 'th<span data-if="company.fax">{{company.fax}}</span>irty days', 'FIFTY', 'zero deposit', 'a couple of weeks', 'one full calendar year', 'XII months', 'Phase II', 'nil',
  ])('refuses "%s"', (words) => refused(say(words), /number|prose/i));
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
