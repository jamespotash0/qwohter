import { describe, expect, it } from 'vitest';
import { QUOTE_SYSTEM_RULES } from '../../../supabase/functions/_shared/proposal-engine/prompt.ts';
import { renderQuote } from '../../../supabase/functions/_shared/proposal-engine/repeat.ts';
import { validateQuote } from '../../../supabase/functions/_shared/proposal-engine/quote-validate.ts';
import { CLOSING, INTRO, ITEMS, LOCKED, PRICING, TEMPLATE, line, markup, quoteView } from './fixtures/quote';

const view = quoteView([line('a'), line('b')], [markup(30), { type: 'labor', crew: 1, ratePerDayCents: 50_000, days: 1 }]);
const errors = (t: string) => validateQuote(t, view, LOCKED);
const withIntro = (words: string) => TEMPLATE.replace('Thank you for the opportunity.', words);
const withPricing = (words: string) => TEMPLATE.replace(PRICING, PRICING.replace('<table>', `${words}<table>`));
const withPayment = (words: string) => TEMPLATE.replace(CLOSING, CLOSING.replace('<p data-if', `${words}<p data-if`));

describe('words beside amounts', () => {
  it.each(['Pricing', 'Price:', 'investment', 'Cost summary', 'Proposal TOTAL', 'Summary', 'Description', 'Item', 'Amount'])('allows the pricing heading %s', (h) => {
    expect(errors(withPricing(`<h2>${h}</h2>`))).toEqual([]);
  });
  it.each(['Payment', 'Payment terms:', 'Terms of payment', 'DEPOSIT AND PAYMENT'])('allows the payment heading %s', (h) => {
    expect(errors(withPayment(`<h2>${h}</h2>`))).toEqual([]);
  });
  it.each(['Price per door', 'Amount due at signing', 'Optional items', 'Prices are per door.', 'Refundable', 'Optional', 'Amount already paid'])('refuses "%s" in either block', (words) => {
    expect(errors(withPricing(`<p>${words}</p>`)).join()).toMatch(/only a heading/);
    expect(errors(withPayment(`<p>${words}</p>`)).join()).toMatch(/only a heading/);
    expect(errors(withPricing(`<p><b>Price</b> ${words}</p>`)).join()).toMatch(/only a heading/);
  });
  it('does not let a payment heading stand in the pricing block', () => {
    expect(errors(withPricing('<h2>Payment</h2>')).join()).toMatch(/only a heading/);
  });
  it('judges only the text around the slot when the block also holds the products', () => {
    const shared = TEMPLATE.replace(ITEMS, ITEMS.replace('</section>', '<p>Thanks for asking.</p><h2>Payment</h2><p data-if="terms.summary">{{terms.summary}}</p></section>')).replace(CLOSING, '<section data-block="closing">{{block:terms}}</section>');
    expect(errors(shared)).toEqual([]);
    expect(errors(shared.replace('<h2>Payment</h2>', '<p>Prices are per door.</p>')).join()).toMatch(/only a heading/);
  });
});

describe('installation claims', () => {
  it.each(['Material only.', 'Materials only.', 'Supply only.', 'Installation is not in our scope.', 'We install doors.'])('refuses %s', (words) => {
    expect(errors(withIntro(words)).join()).toMatch(/installation or labor|may not be in prose/);
  });
  it.each(['We furnish and install walls.', 'Furnished and installed.', 'Furnishing and installing walls.', 'We supply and install walls.', 'Supplied and installed by our team.', 'Supplying and installing walls.', 'Our installer calls.', 'Our installers call.'])('allows %s', (words) => {
    expect(errors(withIntro(words))).toEqual([]);
  });
  it('allows a Furnish and install heading', () => {
    expect(errors(withIntro('Thanks.</p><h2>Furnish and install</h2><p>Welcome.'))).toEqual([]);
  });
});

describe('ordinary sentences', () => {
  it.each(['Have a great day.', 'Second to none.', 'Total satisfaction.', 'Our team takes pride in delivering quality workmanship.', 'For many years.', 'Delivering excellence, results and service.'])('allows %s', (words) => {
    expect(errors(withIntro(words))).toEqual([]);
  });
  it.each(['Delivering on time.', 'Delivering the doors.', 'Have a great week.', 'Total cost.', 'Second coat.', 'For many days.'])('still refuses %s', (words) => {
    expect(errors(withIntro(words))).not.toEqual([]);
  });
});

describe('closing text spacing', () => {
  it('prints what the dealer wrote byte for byte', () => {
    const locked = { terms: '<p>First clause.<br><br>Second clause.</p><br><br>' };
    const html = renderQuote(TEMPLATE, view, locked);
    expect(html).toContain('<p>First clause.<br><br>Second clause.</p><br><br></section>');
  });
  it('still tidies the line breaks that empty values leave', () => {
    const t = withIntro('Thanks.<br><br><br>Welcome.');
    expect(renderQuote(t, view, LOCKED)).toContain('Thanks.<br>Welcome.');
  });
  it('leaves a value\'s own line breaks alone', () => {
    const v = quoteView([line('a', 'v1', { options: ['One', '', 'Two'] })], [markup(30)]);
    expect(v.items[v.itemOrder[0]!]!.options).toContain('\n\n');
    expect(renderQuote(TEMPLATE.replace('{{item.name}} ', '{{item.name}} <span data-if="item.options">{{item.options}}</span>'), v, LOCKED)).toContain('One<br><br>Two');
  });
});

describe('the quote prompt', () => {
  it('tells the model which headings may sit beside amounts and what it may say about installing', () => {
    expect(QUOTE_SYSTEM_RULES).toMatch(/Cost summary/);
    expect(QUOTE_SYSTEM_RULES).toMatch(/Terms of payment/);
    expect(QUOTE_SYSTEM_RULES).toMatch(/supply and install/);
    expect(QUOTE_SYSTEM_RULES).toMatch(/material only/i);
  });
});
