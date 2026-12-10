/** Quoting-flow proposals are ordinary proposal rows; this adds what the table shows for them. */

import type { Proposal } from '@/services/proposalsService';
import type { BidListRow } from '@/services/bidsService';

/** proposals.flow on rows the quoting flow owns. */
export const QUOTE_FLOW = 'quote';

/** Said when a typed name matched several contacts and a new one was made. */
export const customerAmbiguityNote = (name: string, matches: number) =>
  `There are ${matches} ${name.trim()}s. I made a new one; merge if it's the same person.`;

export const isQuoteProposal = (p: Pick<Proposal, 'flow'>) => p.flow === QUOTE_FLOW;

/** Marks quote rows to open in the workspace and adds their variation sub-rows and price. */
export function withQuoteDetails(p: Proposal, detail?: BidListRow): Proposal {
  if (!isQuoteProposal(p)) return p;
  return {
    ...p,
    source: 'bid',
    project_name: p.project_name || 'Untitled proposal',
    // Dollars for the table; the highest variation is the figure a dealer scans for.
    // A won job is worth its contract price, not a change order still being priced.
    total_value: p.status === 'Won' || detail?.maxSellCents == null ? p.total_value : detail.maxSellCents / 100,
    // One variation is just the proposal; numbering .1 appears only with two or more.
    variations: detail && detail.variations.length > 1
      ? detail.variations.map((v, i) => ({
          id: v.id,
          number: `${p.proposal_number}.${i + 1}`,
          name: v.name,
          totalValue: v.sellCents === null ? null : v.sellCents / 100,
        }))
      : undefined,
  };
}

/** withQuoteDetails over a list: every view that totals proposals (table, panels, Analytics) prices quote rows this way. */
export function withAllQuoteDetails(proposals: Proposal[], details: BidListRow[]): Proposal[] {
  const byId = new Map(details.map((d) => [d.id, d]));
  return proposals.map((p) => withQuoteDetails(p, byId.get(p.id)));
}
