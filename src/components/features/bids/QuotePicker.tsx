/** Which variation of the proposal is on screen; numbered {bid}.{n} like the Proposals list. */

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { fmtCents } from '@shared/bid/money.ts';
import type { BidVariation } from '@/services/bidsService';

/** ?variation=new: nothing picked, so the next upload opens one. */
export const NEW_QUOTE = 'new';

interface Props {
  bidNumber: string;
  variations: BidVariation[];
  /** Unset while a new variation waits for its first upload. */
  current?: BidVariation;
  sellOf: (id: string) => number | undefined;
  onPick: (id: string) => void;
}

export function QuotePicker({ bidNumber, variations, current, sellOf, onPick }: Props) {
  const label = (i: number) => `${bidNumber}.${i + 1}`;
  const at = variations.findIndex(v => v.id === current?.id);
  return (
    <Select value={current?.id ?? ''} onValueChange={onPick}>
      <SelectTrigger className="h-10 w-auto min-w-0 max-w-full gap-2 text-left sm:max-w-80" aria-label="Variation">
        <SelectValue>
          <span className="block truncate whitespace-nowrap">
            <span className="tabular-nums text-[var(--content-muted-text)]">{label(current ? at : variations.length)}</span> {current?.name ?? 'New variation'}
          </span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {variations.map((v, i) => {
          const sell = sellOf(v.id);
          return (
            <SelectItem key={v.id} value={v.id}>
              <span className="flex w-72 max-w-[70vw] items-baseline justify-between gap-4">
                <span className="truncate whitespace-nowrap"><span className="tabular-nums text-[var(--content-muted-text)]">{label(i)}</span> {v.name}</span>
                <span className="shrink-0 tabular-nums text-[var(--content-muted-text)]">{sell === undefined ? 'No lines yet' : fmtCents(sell)}</span>
              </span>
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
