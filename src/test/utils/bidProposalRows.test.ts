import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { render } from '@testing-library/react';
import { BidVariationRows } from '@/components/features/proposals/table/BidVariationRows';
import { customerAmbiguityNote, withAllQuoteDetails, withQuoteDetails } from '@/utils/bidProposalRows';
import { calculatePipelineValue, calculateQuotedByMonth } from '@/utils/analyticsCalculations';
import { groupProposalsByVersion, groupKey } from '@/utils/proposalVersionGrouping';
import { createMockProposal } from '@/test/fixtures/proposals';
import type { BidListRow } from '@/services/bidsService';

const quote = (over = {}) => createMockProposal({ id: 'b1', proposal_number: '1001', project_name: 'Atrium', flow: 'quote', ...over });
const detail = (over: Partial<BidListRow> = {}) =>
  ({
    id: 'b1', variationCount: 2, minSellCents: 5241000, maxSellCents: 6188000, flagCount: 0,
    variations: [{ id: 'v1', name: 'Fabric', sellCents: 5241000 }, { id: 'v2', name: 'Glass', sellCents: 6188000 }],
    ...over,
  }) as BidListRow;

describe('withQuoteDetails', () => {
  it('leaves legacy proposals alone', () => {
    const legacy = createMockProposal({ id: 'p1', flow: 'legacy', proposal_source: 'Referral' });
    expect(withQuoteDetails(legacy, detail())).toBe(legacy);
  });

  it('numbers variation sub-rows only when there are two or more, and shows the top price', () => {
    const row = withQuoteDetails(quote(), detail());
    expect(row.source).toBe('bid');
    expect(row.total_value).toBe(61880);
    expect(row.variations).toEqual([
      { id: 'v1', number: '1001.1', name: 'Fabric', totalValue: 52410 },
      { id: 'v2', number: '1001.2', name: 'Glass', totalValue: 61880 },
    ]);
    expect(withQuoteDetails(quote(), detail({ variations: [{ id: 'v1', name: 'Fabric', sellCents: 100 }] })).variations).toBeUndefined();
  });
});

describe('withAllQuoteDetails', () => {
  it('lets analytics count legacy rows at total_value and quote rows at their version total', () => {
    const legacy = createMockProposal({ id: 'p1', proposal_number: '900', flow: 'legacy', status: 'Submitted', total_value: 1000 });
    // Quote rows carry no total_value; without the merge they'd count as $0.
    const rows = withAllQuoteDetails([legacy, quote({ status: 'Draft', total_value: null })], [detail()]);
    expect(rows.map((r) => r.total_value)).toEqual([1000, 61880]);
    expect(calculatePipelineValue(rows)).toBe(62880);
  });

  it('buckets value quoted into six months ending now, dropping older rows', () => {
    const now = new Date();
    const at = (monthsAgo: number) => new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1, 12).toISOString();
    const rows = withAllQuoteDetails([
      createMockProposal({ id: 'p1', flow: 'legacy', total_value: 1000, created_at: at(5) }),
      createMockProposal({ id: 'p2', flow: 'legacy', total_value: 9999, created_at: at(6) }),
      quote({ total_value: null, created_at: at(0) }),
    ], [detail()]);
    expect(calculateQuotedByMonth(rows).map((m) => m.value)).toEqual([1000, 0, 0, 0, 0, 61880]);
  });
});

describe('customerAmbiguityNote', () => {
  it('names the count and the person', () => {
    expect(customerAmbiguityNote(' John Smith ', 2)).toBe("There are 2 John Smiths. I made a new one; merge if it's the same person.");
  });
});

describe('grouping quote proposals', () => {
  it('never merges a quote proposal with a legacy proposal of the same number', () => {
    const legacy = createMockProposal({ id: 'p1', proposal_number: '1001' });
    const groups = groupProposalsByVersion([legacy, withQuoteDetails(quote(), detail())]);
    expect(groups).toHaveLength(2);
    expect(groupKey(withQuoteDetails(quote(), detail()))).toBe('bid:b1');
  });
});

describe('selection', () => {
  it('variation sub-rows have no checkbox; only the proposal row selects', () => {
    const table = { getVisibleLeafColumns: () => [{ id: 'select', getSize: () => 32 }, { id: 'proposal_number', getSize: () => 100 }] };
    const { container } = render(
      createElement('table', null, createElement('tbody', null,
        createElement(BidVariationRows, { bid: withQuoteDetails(quote(), detail()), table: table as never, onOpen: () => {} })))
    );
    expect(container.querySelectorAll('tr')).toHaveLength(2);
    expect(container.querySelector('input[type=checkbox]')).toBeNull();
  });
});
