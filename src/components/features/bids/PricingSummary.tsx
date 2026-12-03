/** Sell, profit and margin of the selected variation, priced in the browser from the current version's ops. */

import { fmtCents, pct1 } from '@shared/bid/money.ts';
import type { Priced, PricedVariation } from '@shared/bid/types.ts';

interface Props {
  priced: Priced;
  variationId?: string;
  /** Stored totals of the version before the current one. */
  previous?: { number: number; totals: Priced };
}

const pick = (p: Priced | undefined, id?: string): PricedVariation | undefined => p?.variations?.find(v => v.variationId === id);

export function PricingSummary({ priced, variationId, previous }: Props) {
  const v = pick(priced, variationId);
  if (!v) return null;
  const before = pick(previous?.totals, variationId);
  const delta = before ? v.sellCents - before.sellCents : null;
  return (
    <div className="grid grid-cols-3 gap-2 rounded-lg border p-3 text-sm">
      <div>
        <div className="text-xs text-gray-500">Sell</div>
        <div className="font-semibold tabular-nums">{fmtCents(v.sellCents)}</div>
        {delta !== null && previous && (
          <div className="text-xs text-gray-500 tabular-nums">
            {delta > 0 ? '+' : ''}{fmtCents(delta)} vs v{previous.number}
          </div>
        )}
      </div>
      <div>
        <div className="text-xs text-gray-500">Profit</div>
        <div className="font-semibold tabular-nums">{fmtCents(v.profitCents)}</div>
      </div>
      <div>
        <div className="text-xs text-gray-500">Margin</div>
        <div className="font-semibold tabular-nums">{pct1(v.margin)}</div>
      </div>
    </div>
  );
}
