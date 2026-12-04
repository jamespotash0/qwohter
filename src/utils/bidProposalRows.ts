/** Bids shaped as proposal-table rows, so one table lists both. */

import type { Proposal } from '@/services/proposalsService';
import type { BidListRow } from '@/services/bidsService';

const STATUS: Record<string, string> = { sent: 'Submitted', won: 'Won', lost: 'Rejected' };

/** Table status label -> bids.status; labels with no bid equivalent (Pending Approval) map to null. */
const BID_STATUS: Record<string, string> = { Draft: 'draft', Submitted: 'sent', Won: 'won', Rejected: 'lost' };
export const bidStatusLabel = (status: string): string => STATUS[status] ?? 'Draft';
export const bidStatusFor = (label: string): string | null => BID_STATUS[label] ?? null;

/** Bulk selections mix both kinds; legacy mutations must never see a bid id. */
export function splitBulkIds(ids: string[], bidIds: string[]) {
  const isBid = new Set(bidIds);
  const unique = [...new Set(ids)];
  return { legacy: unique.filter(id => !isBid.has(id)), bids: unique.filter(id => isBid.has(id)) };
}

export function bidToProposalRow(b: BidListRow): Proposal {
  return {
    id: b.id,
    source: 'bid',
    proposal_number: b.bid_number,
    project_name: b.name || 'Untitled proposal',
    client_name: b.clientName,
    client_company: null,
    job_location: b.site_address,
    // Dollars for the table; the highest variation is the figure a dealer scans for.
    total_value: b.maxSellCents === null ? null : b.maxSellCents / 100,
    // One variation is just the proposal; numbering .1 appears only with two or more.
    variations: b.variations.length > 1
      ? b.variations.map((v, i) => ({
          id: v.id,
          number: `${b.bid_number}.${i + 1}`,
          name: v.name,
          totalValue: v.sellCents === null ? null : v.sellCents / 100,
        }))
      : undefined,
    status: bidStatusLabel(b.status),
    archived: b.status === 'archived',
    is_complete: true,
    is_main_version: true,
    is_on_board: false,
    organization_id: b.organization_id,
    created_at: b.created_at,
    updated_at: b.updated_at,
    created_by: b.created_by,
    form_data: {},
  } as Proposal;
}
