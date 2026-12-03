import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { render } from '@testing-library/react';
import { BidVariationRows } from '@/components/features/proposals/table/BidVariationRows';
import { bidToProposalRow, splitBulkIds, bidStatusFor } from '@/utils/bidProposalRows';
import { groupProposalsByVersion, groupKey } from '@/utils/proposalVersionGrouping';
import { createMockProposal } from '@/test/fixtures/proposals';
import type { BidListRow } from '@/services/bidsService';

const bid = (over: Partial<BidListRow> = {}) =>
  ({
    id: 'b1', bid_number: '1001', name: 'Atrium', status: 'draft', site_address: null, clientName: 'Acme',
    organization_id: 'o', created_at: '', updated_at: '', created_by: null,
    variationCount: 2, minSellCents: 5241000, maxSellCents: 6188000, flagCount: 0,
    variations: [{ id: 'v1', name: 'Fabric', sellCents: 5241000 }, { id: 'v2', name: 'Glass', sellCents: 6188000 }],
    ...over,
  }) as BidListRow;

describe('bidToProposalRow', () => {
  it('maps bid status to the table vocabulary', () => {
    expect(bidToProposalRow(bid({ status: 'sent' })).status).toBe('Submitted');
    expect(bidToProposalRow(bid({ status: 'won' })).status).toBe('Won');
    expect(bidToProposalRow(bid({ status: 'lost' })).status).toBe('Rejected');
    expect(bidToProposalRow(bid({ status: 'draft' })).status).toBe('Draft');
  });

  it('numbers variation sub-rows only when there are two or more', () => {
    expect(bidToProposalRow(bid()).variations).toEqual([
      { id: 'v1', number: '1001.1', name: 'Fabric', totalValue: 52410 },
      { id: 'v2', number: '1001.2', name: 'Glass', totalValue: 61880 },
    ]);
    expect(bidToProposalRow(bid({ variations: [{ id: 'v1', name: 'Fabric', sellCents: 100 }] })).variations).toBeUndefined();
  });
});

describe('grouping bids', () => {
  it('never merges a bid with a legacy proposal of the same number', () => {
    const legacy = createMockProposal({ id: 'p1', proposal_number: '1001' });
    const groups = groupProposalsByVersion([legacy, bidToProposalRow(bid())]);
    expect(groups).toHaveLength(2);
    expect(groupKey(bidToProposalRow(bid()))).toBe('bid:b1');
  });
});

describe('bulk id routing', () => {
  it('splits a mixed selection into legacy and bid ids without duplicates', () => {
    expect(splitBulkIds(['p1', 'b1', 'p2', 'b1'], ['b1', 'b2'])).toEqual({ legacy: ['p1', 'p2'], bids: ['b1'] });
  });

  it('maps table statuses to bid statuses', () => {
    expect(['Draft', 'Submitted', 'Won', 'Rejected'].map(bidStatusFor)).toEqual(['draft', 'sent', 'won', 'lost']);
    expect(bidStatusFor('Pending Approval')).toBeNull();
  });
});

describe('selection', () => {
  it('variation sub-rows have no checkbox; only the bid row selects', () => {
    const table = { getVisibleLeafColumns: () => [{ id: 'select', getSize: () => 32 }, { id: 'proposal_number', getSize: () => 100 }] };
    const { container } = render(
      createElement('table', null, createElement('tbody', null,
        createElement(BidVariationRows, { bid: bidToProposalRow(bid()), table: table as never, onOpen: () => {} })))
    );
    expect(container.querySelectorAll('tr')).toHaveLength(2);
    expect(container.querySelector('input[type=checkbox]')).toBeNull();
  });
});
