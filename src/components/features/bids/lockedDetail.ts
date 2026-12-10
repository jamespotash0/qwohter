/** A locked proposal shows its signed (or last priced) version. Live lines can differ: a customer may sign an older link. */

import type { BidDetail, BidLine } from '@/services/bidsService';
import type { Snapshot } from '@shared/bid/types.ts';

export function lockedDetail(data: BidDetail): BidDetail {
  const { status, current_version_id, won_variation_id } = data.bid;
  const snapshot = data.versions.find(v => v.id === current_version_id)?.snapshot as unknown as Snapshot | undefined;
  // A change order works on the live lines, like a draft.
  if (data.changeOrder || !['Won', 'Rejected'].includes(status ?? '') || !snapshot) return data;
  return {
    ...data,
    variations: snapshot.variations.flatMap(s => {
      const row = data.variations.find(v => v.id === s.id);
      return row ? [{ ...row, ...s, status: s.id === won_variation_id ? 'active' : row.status }] : [];
    }),
    lines: snapshot.lines.map((l, i) => ({
      id: l.id, variation_id: l.variationId, manufacturer: l.manufacturer, part_number: l.partNumber, description: l.description, options: l.options,
      tag: l.tag, product_type: l.productType, spec_section: l.specSection, quantity: l.quantity, unit: l.unit,
      net_unit_cents: l.netUnitCents, net_ext_cents: l.netExtCents, category: l.category, status: l.status,
      // The snapshot is already in the quote's order.
      removed_at: null, created_at: '', line_no: i,
    }) as BidLine),
  };
}
