import { describe, expect, it } from 'vitest';
import { blockTexts, diffBlocks, diffWords, pending } from '@/components/features/bids/docReview';

describe('diffWords', () => {
  it('marks removed and added words, keeping the rest', () => {
    expect(diffWords('Thank you for the opportunity.', 'Thank you so much for the chance.')).toEqual([
      { text: 'Thank you ', op: '=' }, { text: 'so much ', op: '+' }, { text: 'for the ', op: '=' },
      { text: 'opportunity.', op: '-' }, { text: 'chance.', op: '+' },
    ]);
    expect(diffWords('same', 'same')).toEqual([{ text: 'same', op: '=' }]);
  });
});

describe('diffBlocks', () => {
  const before = [{ id: 'a', text: 'Alpha' }, { id: 'b', text: 'Beta' }, { id: 'c', text: 'Gamma  text' }];
  it('finds changed, added and removed parts; whitespace alone is no change', () => {
    const after = [{ id: 'a', text: 'Alpha one' }, { id: 'c', text: 'Gamma text' }, { id: 'd', text: 'Delta' }];
    expect(diffBlocks(before, after)).toEqual([
      { id: 'a', kind: 'changed', words: [{ text: 'Alpha', op: '=' }, { text: ' one', op: '+' }] },
      { id: 'd', kind: 'added', text: 'Delta' },
      { id: 'b', kind: 'removed', text: 'Beta', after: 'a' },
    ]);
  });

  it('a removed first part sits at the top', () => {
    expect(diffBlocks(before, before.slice(1))).toEqual([{ id: 'a', kind: 'removed', text: 'Alpha', after: null }]);
  });

  it('kept parts are no longer pending; an undone one drops out by itself', () => {
    const review = { baseRenderId: 'r1', baseBlocks: before, renderId: 'r2', kept: ['a'] };
    expect(pending(review, [{ id: 'a', text: 'A!' }, { id: 'b', text: 'Beta' }, { id: 'c', text: 'Gamma text' }])).toEqual([]);
  });
});

describe('blockTexts', () => {
  it('reads each part, not the page styles', () => {
    expect(blockTexts('<style data-block="s">p{}</style><p data-block="a">One <b>two</b></p><section data-block="b">Three</section>'))
      .toEqual([{ id: 'a', text: 'One two' }, { id: 'b', text: 'Three' }]);
  });
});
