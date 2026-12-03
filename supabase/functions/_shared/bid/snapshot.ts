// DB rows -> the Snapshot that pricing and versions work from.
import type { Category, LineStatus, Snapshot } from './types.ts';

export interface VariationRow { id: string; name: string; sort: number }
export interface LineRow {
  id: string; variation_id: string | null; manufacturer: string | null; part_number: string | null; description: string;
  options: string[] | null; tag: string | null; product_type: string | null; spec_section: string | null;
  quantity: number | string; unit: string | null; net_unit_cents: number | null; net_ext_cents: number | null;
  category: string; status: string; removed_at: string | null; created_at: string; line_no?: number | null;
}

export function snapshotFrom(variations: VariationRow[], lines: LineRow[]): Snapshot {
  return {
    variations: [...variations].sort((a, b) => a.sort - b.sort).map(v => ({ id: v.id, name: v.name, sort: v.sort })),
    lines: lines
      .filter(l => !l.removed_at && l.variation_id)
      // One insert shares created_at, so line_no keeps the quote's order.
      .sort((a, b) => a.created_at.localeCompare(b.created_at)
        || (a.line_no ?? Infinity) - (b.line_no ?? Infinity) || a.id.localeCompare(b.id))
      .map(l => ({
        id: l.id, variationId: l.variation_id!, manufacturer: l.manufacturer, partNumber: l.part_number, description: l.description,
        options: l.options ?? [], tag: l.tag, productType: l.product_type, specSection: l.spec_section,
        quantity: Number(l.quantity), unit: l.unit, netUnitCents: l.net_unit_cents ?? 0, netExtCents: l.net_ext_cents ?? 0,
        category: l.category as Category, status: l.status as LineStatus,
      })),
  };
}
