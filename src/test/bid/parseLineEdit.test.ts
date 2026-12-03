import { describe, expect, it } from 'vitest';
import { parseLineEdit } from '@/components/features/bids/parseLineEdit';

describe('parseLineEdit', () => {
  it('builds a patch with recomputed ext', () => {
    expect(parseLineEdit(' Wall ', '2.5', '10.00')).toEqual({
      patch: { description: 'Wall', quantity: 2.5, net_unit_cents: 1000, net_ext_cents: 2500 },
    });
  });
  it.each([['', '1', '1'], ['d', '', '1'], ['d', '  ', '1'], ['d', '0', '1'], ['d', '-2', '1'], ['d', 'x', '1'], ['d', '1', ''], ['d', '1', 'abc']])(
    'rejects %j %j %j',
    (d, q, u) => expect(parseLineEdit(d, q, u)).toHaveProperty('error'),
  );
});
