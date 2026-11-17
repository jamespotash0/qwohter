import { describe, expect, it } from 'vitest';
import { article, counted, countUnit, fmtDate, money } from '../../../supabase/functions/_shared/proposal-engine/format.ts';
import { render } from '../../../supabase/functions/_shared/proposal-engine/slots.ts';

describe('format', () => {
  it('formats money and treats non-numbers as zero', () => {
    expect(money(55524)).toBe('$55,524.00');
    expect(money(undefined)).toBe('$0.00');
  });

  it('writes counts as words with the digit', () => {
    expect(counted(12)).toBe('TWELVE (12)');
    expect(counted(3)).toBe('THREE (3)');
    expect(counted(150)).toBe('150 (150)');
  });

  it('formats ISO dates in UTC', () => {
    expect(fmtDate('2025-06-25')).toBe('Jun 25, 2025');
  });

  it('chooses a or an by sound', () => {
    expect(article('Aluminum Track System')).toBe('an');
    expect(article('Pre-Drilled Steel Beam')).toBe('a');
    expect(article('Unistrut Support Structure')).toBe('a');
    expect(article('hour-rated jamb')).toBe('an');
    expect(article('STC rating')).toBe('an');
  });

  it('pluralizes the unit unless the count is exactly 1', () => {
    expect(countUnit('1', 'day')).toBe('1 day');
    expect(countUnit('3-4', 'day')).toBe('3-4 days');
  });
});

describe('render', () => {
  const view = {
    items: { p_7: { trackSystem: 'Aluminum Track System', price: '$55,524.00' } },
    lead: { d: '1' },
    company: { logo: 'data:x' },
  };

  it('puts the article outside the highlighted value', () => {
    expect(render('<p>using {{items.p_7.trackSystem|a}}</p>', view, {}))
      .toBe('<p>using an <span class="f">Aluminum Track System</span></p>');
  });

  it('applies the count filter', () => {
    expect(render('<p>{{lead.d|count:day}}</p>', view, {})).toBe('<p><span class="f">1 day</span></p>');
  });

  it('fills slots inside tags without a span', () => {
    expect(render('<img src="{{company.logo}}">', view, {})).toBe('<img src="data:x">');
  });

  it('inserts locked blocks and fills their slots', () => {
    expect(render('{{block:terms}}', view, { terms: '<p>{{items.p_7.price}}</p>' }))
      .toBe('<p><span class="f">$55,524.00</span></p>');
  });

  it('escapes values', () => {
    expect(render('<p>{{x}}</p>', { x: 'a & <b>' }, {})).toBe('<p><span class="f">a &amp; &lt;b&gt;</span></p>');
  });
});
