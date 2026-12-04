/** Which quote (variation) of the proposal is on screen; numbered {bid}.{n} like the Proposals list. */

import { Plus } from '@phosphor-icons/react';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { fmtCents } from '@shared/bid/money.ts';
import type { BidVariation } from '@/services/bidsService';

export const NEW_QUOTE = 'new';

interface Props {
  bidNumber: string;
  variations: BidVariation[];
  /** Unset while a new quote waits for its first upload. */
  current?: BidVariation;
  sellOf: (id: string) => number | undefined;
  onPick: (id: string) => void;
  onNew: () => void;
}

export function QuotePicker({ bidNumber, variations, current, sellOf, onPick, onNew }: Props) {
  const label = (i: number) => `${bidNumber}.${i + 1}`;
  const at = variations.findIndex(v => v.id === current?.id);
  return (
    <Select value={current?.id ?? NEW_QUOTE} onValueChange={v => (v === NEW_QUOTE ? onNew() : onPick(v))}>
      <SelectTrigger className="h-10 w-full min-w-0 text-left sm:w-80" aria-label="Quote">
        <SelectValue>
          <span className="block truncate whitespace-nowrap">
            {current ? <><span className="tabular-nums text-[var(--content-muted-text)]">{label(at)}</span> {current.name}</> : `New Quote ${label(variations.length)}`}
          </span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {variations.map((v, i) => {
          const sell = sellOf(v.id);
          return (
            <SelectItem key={v.id} value={v.id}>
              <span className="flex w-72 items-baseline justify-between gap-4">
                <span className="truncate whitespace-nowrap"><span className="tabular-nums text-[var(--content-muted-text)]">{label(i)}</span> {v.name}</span>
                <span className="shrink-0 tabular-nums text-[var(--content-muted-text)]">{sell === undefined ? 'No lines yet' : fmtCents(sell)}</span>
              </span>
            </SelectItem>
          );
        })}
        <SelectSeparator />
        <SelectItem value={NEW_QUOTE}>
          <span className="flex items-center gap-2">
            <Plus className="h-4 w-4" /> New Quote {current ? '' : label(variations.length)}
          </span>
        </SelectItem>
      </SelectContent>
    </Select>
  );
}
