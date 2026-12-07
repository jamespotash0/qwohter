/** A suggestion's figures, for the dealer only: the variation it's for, and any other whose price would move. */

import { Button } from '@/components/ui/button';
import { fmtCents, pct1 } from '@shared/bid/money.ts';
import type { Priced, PricedVariation } from '@shared/bid/types.ts';
import { changedVariations } from '@shared/bid/variation.ts';

interface Props {
  priced: Priced;
  /** The version it was priced against; unset for a first price. */
  before?: Priced;
  variationId: string;
  nameOf: (id: string) => string | null;
  onSeeLines: () => void;
}

const Row = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div className={`flex justify-between gap-4 ${strong ? 'pt-2 font-semibold text-[var(--content-header-text)]' : ''}`}>
    <dt className={strong ? '' : 'text-[var(--content-muted-text)]'}>{label}</dt>
    <dd className="text-right text-[var(--content-header-text)]">{value}</dd>
  </div>
);

export function PriceCard({ priced, before, variationId, nameOf, onSeeLines }: Props) {
  const find = (p: Priced | undefined, id: string): PricedVariation | undefined => p?.variations?.find(v => v.variationId === id);
  const v = find(priced, variationId);
  if (!v) return null;
  const was = find(before, variationId);
  const delta = was ? v.sellCents - was.sellCents : 0;
  // With no version yet, a variation nobody priced is still at cost.
  const moved = before ? changedVariations(before, priced) : priced.variations.filter(x => x.sellCents !== x.costCents).map(x => x.variationId);
  const others = moved.filter(id => id !== variationId && nameOf(id));
  return (
    <div className="rounded-xl border border-[var(--line)] p-4 text-sm tabular-nums">
      <p className="mb-2 text-xs text-[var(--content-muted-text)]">{nameOf(variationId)}</p>
      <dl>
        <Row label="Your cost" value={fmtCents(v.costCents)} />
        <Row label="Profit" value={`${fmtCents(v.profitCents)} (${pct1(v.margin)} margin)`} />
        {delta !== 0 && <Row label="Change in price" value={`${delta > 0 ? '+' : ''}${fmtCents(delta)}`} />}
        <Row label={v.taxCents > 0 ? 'Customer price, with tax' : 'Customer price'} value={fmtCents(v.sellCents)} strong />
      </dl>
      {others.map(id => {
        const [from, to] = [find(before, id), find(priced, id)!];
        return (
          <p key={id} className="mt-2 border-t border-[var(--line)] pt-2 text-[var(--content-header-text)]">
            Also changes {nameOf(id)}: {from ? `${fmtCents(from.sellCents)} to ${fmtCents(to.sellCents)}` : fmtCents(to.sellCents)}
          </p>
        );
      })}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--content-muted-text)]">
        Only your team sees this
        <Button variant="link" size="sm" className="h-8 px-0 text-[var(--brand-coral-ink)]" onClick={onSeeLines}>See lines</Button>
      </div>
    </div>
  );
}
