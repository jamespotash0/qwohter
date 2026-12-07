/** The quote as the chat builds it: the sheet, and a footer that always shows the math. */

import { WarningCircle } from '@phosphor-icons/react';
import { fmtCents, pct1 } from '@shared/bid/money.ts';
import type { Priced, PricedVariation } from '@shared/bid/types.ts';
import { useSentLinks } from '@/hooks/queries/useSentLinks';
import type { BidDetail, BidVariation } from '@/services/bidsService';
import { olderOffers, stillSigns } from '@/services/sendQuoteService';
import { LinesPanel } from './LinesPanel';

interface Props {
  data: BidDetail;
  /** Live quotes (variations) in sort order; numbered {bid}.{n} like the Proposals list. */
  variations: BidVariation[];
  /** Unset while a new quote waits for its first upload. */
  current?: BidVariation;
  priced: Priced;
  sells: Map<string, number>;
  /** The applied version's stored totals: the price. Unset until something is applied. */
  stored?: Priced;
  versionNumber?: number;
  /** What changed on the lines since that version, not yet applied. */
  unapplied: string[];
  locked: boolean;
  previous?: { number: number; totals: Priced };
}

export function QuotePanel({ data, variations, current, priced, sells, stored, versionNumber, unapplied, locked, previous }: Props) {
  const lines = data.lines.filter(l => l.variation_id === current?.id);
  const docs = data.documents.filter(d => d.variation_id === current?.id);
  const label = (i: number) => `${data.bid.proposal_number}.${i + 1}`;
  const pv: PricedVariation | undefined = priced.variations.find(v => v.variationId === current?.id);
  // Lines the dealer added through the chat (labor, freight, fees) have no bid line behind them.
  const added = pv?.lines.filter(l => !l.lineId) ?? [];
  // Rows show live sells so an edit is visible; the footer shows the applied price, as the list does.
  const price = stored?.variations.find(v => v.variationId === current?.id);
  const before = previous?.totals.variations?.find(v => v.variationId === current?.id);
  const { data: links } = useSentLinks(data.bid.status === 'Submitted' ? data.bid.id : undefined);
  const [older, ...others] = olderOffers(links, data.bid.status, data.bid.current_version_id);
  const delta = price && before ? price.sellCents - before.sellCents : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
          {!docs.length ? (
            <div className="rounded-2xl border border-dashed border-[var(--line)] px-6 py-16 text-center text-sm text-[var(--content-muted-text)]">
              {current || !variations.length
                ? 'The quote builds here as you go. Drop the manufacturer quote in the chat to start.'
                : `Quote ${label(variations.length)} starts when you drop its manufacturer quote in the chat.`}
            </div>
          ) : (
            <>
              <LinesPanel lines={lines} bidId={data.bid.id} sells={sells} added={added} locked={locked} />
            </>
          )}
          </div>
          {lines.length > 0 && (
            <footer className="border-t border-[var(--line)] bg-[var(--accent-cream)] tabular-nums">
              {unapplied.length > 0 && (
                <div className="flex items-start gap-2 border-b border-amber-300 bg-amber-50 px-6 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                  <WarningCircle className="mt-px h-4 w-4 shrink-0" weight="fill" aria-hidden />
                  <span>
                    <span className="font-medium">Unapplied Changes Since Version {versionNumber}:</span> {unapplied.join('; ')}.
                    {' '}Apply a price in the chat to save them.
                  </span>
                </div>
              )}
              {older && (
                <div className="flex items-start gap-2 border-b border-amber-300 bg-amber-50 px-6 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                  <WarningCircle className="mt-0.5 h-4 w-4 shrink-0" weight="fill" aria-hidden />
                  <span className="min-w-0 break-words">
                    {`${stillSigns(older, data.versions)}${others.length ? `, and ${others.length} more older ${others.length === 1 ? 'link is' : 'links are'} open` : ''}. Send again, or cancel the ${others.length ? 'links' : 'link'} in the Sent tab.`}
                  </span>
                </div>
              )}
              {price ? (
                <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2 px-6 py-4">
                  <dl className="flex gap-6 text-sm">
                    <Figure label="Cost" value={fmtCents(price.costCents)} />
                    <Figure label="Profit" value={fmtCents(price.profitCents)} />
                    <Figure label="Margin" value={pct1(price.margin)} />
                  </dl>
                  <div className="text-right">
                    <div className="text-xs text-[var(--content-muted-text)]">
                      Version {versionNumber} Total{price.taxCents > 0 && ' incl. Tax'}
                      {delta !== null && delta !== 0 && previous && ` · ${delta > 0 ? '+' : ''}${fmtCents(delta)} vs Version ${previous.number}`}
                    </div>
                    <div className="text-2xl font-semibold text-[var(--content-header-text)]">{fmtCents(price.sellCents)}</div>
                  </div>
                </div>
              ) : (
                <div className="flex items-end justify-between gap-8 px-6 py-4">
                  <Figure label="Cost" value={fmtCents(pv?.costCents ?? 0)} />
                  <p className="text-sm text-[var(--content-muted-text)]">{locked ? 'No price was applied.' : 'Not priced yet. Tell the chat how to price it.'}</p>
                </div>
              )}
            </footer>
          )}
        </div>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-[var(--content-muted-text)]">{label}</dt>
      <dd className="font-medium text-[var(--content-header-text)]">{value}</dd>
    </div>
  );
}
