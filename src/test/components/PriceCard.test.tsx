import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PriceCard } from '@/components/features/bids/PriceCard';
import type { Priced } from '@shared/bid/types.ts';

const v = (variationId: string, costCents: number, sellCents: number, taxCents = 0) =>
  ({ variationId, costCents, sellCents, taxCents, profitCents: sellCents - taxCents - costCents, margin: (sellCents - taxCents - costCents) / (sellCents - taxCents), lines: [] });
const priced = (...variations: ReturnType<typeof v>[]): Priced => ({ variations });
const nameOf = (id: string) => ({ a: '1001.1 Kwik-Wall', b: '1001.2 Modernfold' })[id] ?? null;
const show = (now: Priced, before?: Priced) => render(<PriceCard priced={now} before={before} variationId="a" nameOf={nameOf} onSeeLines={vi.fn()} />).container;

describe('PriceCard', () => {
  it('shows cost, profit, margin and what the customer pays', () => {
    const text = show(priced(v('a', 4225000, 5437000))).textContent;
    for (const part of ['1001.1 Kwik-Wall', '$42,250.00', '$12,120.00 (22.3% margin)', '$54,370.00', 'Only your team sees this']) expect(text).toContain(part);
  });

  it('says what changed since the last version', () => {
    expect(show(priced(v('a', 100, 5437000)), priced(v('a', 100, 5252000))).textContent).toContain('+$1,850.00');
  });

  it('lists another variation only when its price changes', () => {
    const before = priced(v('a', 100, 1000), v('b', 100, 2000));
    show(priced(v('a', 100, 1500), v('b', 100, 2000)), before);
    expect(screen.queryByText(/1001\.2 Modernfold/)).toBeNull();
    show(priced(v('a', 100, 1500), v('b', 100, 2500)), before);
    expect(screen.getByText(/Also changes 1001\.2 Modernfold/)).toHaveTextContent('$20.00 to $25.00');
  });

  it('on a first price, one still at cost is not a change', () => {
    show(priced(v('a', 100, 150), v('b', 100, 100)));
    expect(screen.queryByText(/Also changes/)).toBeNull();
    show(priced(v('a', 100, 150), v('b', 100, 150)));
    expect(screen.getByText(/Also changes 1001\.2 Modernfold/)).toBeTruthy();
  });

  it('says when tax is in the price', () => {
    expect(show(priced(v('a', 100, 220, 20))).textContent).toContain('Customer price, with tax');
  });
});
