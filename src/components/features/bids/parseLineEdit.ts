import { extCents, toCents } from '@shared/bid/money.ts';
import type { BidLinePatch } from '@/services/bidsService';

export const LINE_EDIT_ERROR = 'Enter a description, quantity above 0 and unit cost.';

export function parseLineEdit(desc: string, qty: string, unit: string): { patch: BidLinePatch } | { error: string } {
  const q = Number(qty);
  const u = toCents(unit);
  if (!desc.trim() || qty.trim() === '' || !Number.isFinite(q) || q <= 0 || u === null) return { error: LINE_EDIT_ERROR };
  return { patch: { description: desc.trim(), quantity: q, net_unit_cents: u, net_ext_cents: extCents(q, u) } };
}
