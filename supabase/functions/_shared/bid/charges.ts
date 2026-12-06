// Spots a quote row that is really a charge (freight, tax, a fee, a credit), not a product.
// Conservative: a false positive hides a real product and stops its markup.
import type { Category } from './types.ts';

const STOP = new Set(['and', 'of', 'the', 'a', 'for', 'plus', 'est', 'estimated', 'total', 'prepaid']);
// Generic words fit any kind of charge on their own ("Fee", "Fuel surcharge").
const GENERIC = new Set(['charge', 'charges', 'fee', 'fees', 'surcharge', 'surcharges', 'cost', 'costs']);
const HEADS: Record<Exclude<Category, 'product' | 'other'>, string[]> = {
  tax: ['sales', 'use', 'tax', 'taxes', 'vat', 'gst', 'hst'],
  freight: ['freight', 'shipping', 'delivery', 'handling', 'transportation', 'fuel', 'frt'],
  fee: ['crating', 'crate', 'packaging', 'restocking', 'discount', 'discounts', 'rebate', 'credit', 'refund', 'allowance', 'adjustment', 'dealer', 'volume', 'trade', 'off', 'list', 'less'],
  labor: ['installation', 'install', 'labor', 'labour'],
};
const ORDER = ['tax', 'freight', 'fee', 'labor'] as const; // "Sales tax on freight" is tax

const words = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const isNumber = (w: string) => /^\d+$/.test(w);

// The one kind a short text is made only of charge words from, or null.
function kindOf(text: string): Exclude<Category, 'product' | 'other'> | null {
  const ws = words(text).filter(w => !STOP.has(w) && !isNumber(w));
  if (!ws.length || ws.length > 5) return null;
  const kinds = new Set<(typeof ORDER)[number]>();
  for (const w of ws) {
    if (GENERIC.has(w)) continue;
    const k = ORDER.find(o => HEADS[o].includes(w));
    if (!k) return null;
    kinds.add(k);
  }
  return ORDER.find(o => kinds.has(o)) ?? 'fee';
}

export function chargeCategory(l: { description: string; partNumber: string | null; netExtCents: number }): Category | null {
  const kind = kindOf(l.description);
  // A credit is never a product, whatever it says.
  if (l.netExtCents < 0) return kind ?? 'fee';
  if (!kind) return null;
  // A real part number means a real product; a charge's "part number" is just the charge word again.
  const pn = (l.partNumber ?? '').trim();
  return pn && !kindOf(pn) ? null : kind;
}
