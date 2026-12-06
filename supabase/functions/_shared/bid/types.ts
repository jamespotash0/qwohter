export type Category = 'product' | 'freight' | 'labor' | 'fee' | 'tax' | 'other';
export type LineStatus = 'ok' | 'needs_review' | 'needs_reprice';
export interface SourceRef { page?: number; quote?: string; row?: number; record?: number }
export interface LineDraft {
  manufacturer: string | null; partNumber: string | null; description: string; options: string[];
  tag: string | null; quantity: number; unit: string | null; listUnitCents: number | null; discountPct: number | null;
  netUnitCents: number; netExtCents: number; category: Category; confidence: number; source: SourceRef;
}
export interface StatedTotals {
  subtotalCents: number | null; freightCents: number | null; taxCents: number | null;
  totalCents: number | null; lineCount: number | null;
}
export interface Extraction {
  manufacturer: string | null; quoteNumber: string | null; quoteDate: string | null;
  projectName: string | null; lines: LineDraft[]; totals: StatedTotals;
}
export type FlagCode = 'subtotal_mismatch' | 'freight_mismatch' | 'total_mismatch' | 'line_math' | 'line_count' | 'no_totals' | 'no_lines' | 'low_confidence';
export interface Flag { code: FlagCode; message: string; lineIndexes: number[] }
export interface CheckResult { ok: boolean; flags: Flag[] }

export interface SnapLine {
  id: string; variationId: string; manufacturer: string | null; partNumber: string | null; description: string;
  options: string[]; tag: string | null; productType: string | null; specSection: string | null; quantity: number; unit: string | null;
  netUnitCents: number; netExtCents: number; category: Category; status: LineStatus;
}
export interface Snapshot { variations: { id: string; name: string; sort: number }[]; lines: SnapLine[] }
export type Scope = { kind: 'all_product' } | { kind: 'manufacturer'; name: string } | { kind: 'category'; category: Category }
  | { kind: 'product_type'; productType: string } | { kind: 'spec_section'; section: string } | { kind: 'lines'; lineIds: string[] };
export type PricingOp = { variationId?: string } & (
  | { type: 'markup_pct'; scope: Scope; pct: number } | { type: 'target_margin_pct'; scope: Scope; pct: number }
  | { type: 'labor'; crew: number; ratePerDayCents: number; days: number; markupPct?: number; label?: string }
  | { type: 'fixed_line'; label: string; costCents?: number; sellCents: number }
  | { type: 'per_unit_charge'; scope: Scope; amountPerUnitCents: number; costPerUnitCents?: number; label: string }
  | { type: 'discount'; scope: Scope; pct?: number; amountCents?: number; label?: string }
  | { type: 'freight'; costCents?: number; sellCents?: number; remove?: boolean }
  | { type: 'round'; scope: Scope; toCents: number } | { type: 'target_total'; totalCents: number; adjust: Scope }
  | { type: 'override_line'; lineId: string; sellCents: number } | { type: 'tax'; pct: number; scope?: Scope });
export interface PricedLine { key: string; lineId: string | null; label: string; category: Category; costCents: number; sellCents: number; opIndex: number | null }
/** sellCents is what the customer pays: it already includes taxCents. Never add the two. */
export interface PricedVariation { variationId: string; lines: PricedLine[]; costCents: number; sellCents: number; taxCents: number; profitCents: number; margin: number }
export interface Priced { variations: PricedVariation[] }
