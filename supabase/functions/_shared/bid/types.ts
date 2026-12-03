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
