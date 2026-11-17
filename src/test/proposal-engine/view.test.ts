import { describe, expect, it } from 'vitest';
import { buildView } from '../../../supabase/functions/_shared/proposal-engine/view.ts';
import { orgRow, proposalRow } from './fixtures/proposal';

describe('buildView', () => {
  const view = buildView(proposalRow(), orgRow());

  it('keys items by sanitized product id, in product order', () => {
    expect(view.itemOrder).toEqual(['prod-a1', 'prod_b2', 'prod-c3']);
    expect(view.itemCount.words).toBe('THREE (3)');
  });

  it('prices an item from the pricing lines linked to it', () => {
    expect(view.items['prod-a1'].price).toBe('$55,524.00');
    expect(view.items['prod_b2'].price).toBe('$30,000.00');
  });

  it('formats wall specs as strings', () => {
    const a = view.items['prod-a1'];
    expect(a.panelCount).toBe('TWELVE (12)');
    expect(a.stc).toBe('56');
    expect(a.width).toBe(`48'-2"`);
    expect(a.trackType).toBe('Aluminum Track System');
    expect(a.sealsTop).toBe('');
  });

  it('takes totals from the saved pricing summary', () => {
    expect(view.pricing.total).toBe('$116,624.00');
    expect(view.pricing.sections['sec-lab']).toEqual({ name: 'Installation', total: '$21,624.00' });
  });

  it('writes lead time durations with their unit', () => {
    expect(view.leadTimes['ph-track']).toEqual({ name: 'Track delivery', duration: '1-2 weeks' });
    expect(view.leadTimes['ph-panel-install'].duration).toBe('1 day');
  });

  it('formats dates and company details', () => {
    expect(view.proposal).toEqual({ number: '15565 LS', date: 'Jun 25, 2025', validUntil: 'Aug 24, 2025' });
    expect(view.company.logo).toBe('data:image/png;base64,AAAA');
    expect(view.info.clientName).toBe('Pat Rivera');
    expect(view.info.isUnion).toBe('Non-Union');
  });

  it('keeps every other item unchanged when one is removed', () => {
    const row = proposalRow();
    row.form_data.products.items.shift();
    const after = buildView(row, orgRow());
    expect(after.items['prod_b2']).toEqual(view.items['prod_b2']);
    expect(after.items['prod-a1']).toBeUndefined();
    expect(after.itemCount.words).toBe('TWO (2)');
  });

  it('renders zero prices when pricing is missing', () => {
    const row = proposalRow() as { form_data: Record<string, unknown> } & ReturnType<typeof proposalRow>;
    delete (row.form_data as Record<string, unknown>).pricing;
    const bare = buildView(row, orgRow());
    expect(bare.pricing.total).toBe('$0.00');
    expect(bare.items['prod-a1'].price).toBe('$0.00');
  });
});
