// Which variations a pricing change really touches.
import type { Priced, PricedVariation } from './types.ts';

// Amounts by label, not by key: keys carry the rule's position, which moves when a rule is split per variation.
const money = (v: PricedVariation) => JSON.stringify([
  v.costCents, v.sellCents, v.taxCents, v.lines.map(l => `${l.lineId ?? ''}|${l.label}|${l.costCents}|${l.sellCents}`).sort(),
]);

export function changedVariations(before: Priced, after: Priced): string[] {
  const was = new Map(before.variations.map(v => [v.variationId, money(v)]));
  return after.variations.filter(v => was.get(v.variationId) !== money(v)).map(v => v.variationId);
}
