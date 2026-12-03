// Totals check: a mismatch must flag, never pass silently.
import { extCents, fmtCents } from './money.ts';
import type { CheckResult, Extraction, Flag } from './types.ts';

export const LOW_CONFIDENCE = 0.8;

const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);

export function checkExtraction(ex: Extraction): CheckResult {
  const { lines, totals: t } = ex;
  if (!lines.length) {
    return { ok: false, flags: [{ code: 'no_lines', message: 'No line items were found in this quote.', lineIndexes: [] }] };
  }
  const flags: Flag[] = [];
  const idx = (pred: (i: number) => boolean) => lines.map((_, i) => i).filter(pred);

  const badMath = idx(i => Math.abs(extCents(lines[i].quantity, lines[i].netUnitCents) - lines[i].netExtCents) > 1);
  if (badMath.length) {
    flags.push({ code: 'line_math', message: 'Quantity times unit price does not equal the extended price.', lineIndexes: badMath });
  }

  const goods = lines.filter(l => l.category !== 'freight' && l.category !== 'tax');
  const goodsSum = sum(goods.map(l => l.netExtCents));
  if (t.subtotalCents != null && goodsSum !== t.subtotalCents) {
    flags.push({ code: 'subtotal_mismatch', message: `Line items add up to ${fmtCents(goodsSum)} but the quote's subtotal is ${fmtCents(t.subtotalCents)}.`, lineIndexes: [] });
  }
  const freightSum = sum(lines.filter(l => l.category === 'freight').map(l => l.netExtCents));
  if (t.freightCents != null && freightSum !== t.freightCents) {
    flags.push({ code: 'freight_mismatch', message: `Freight lines add up to ${fmtCents(freightSum)} but the quote's freight is ${fmtCents(t.freightCents)}.`, lineIndexes: idx(i => lines[i].category === 'freight') });
  }
  const allSum = sum(lines.map(l => l.netExtCents));
  if (t.totalCents != null && allSum !== t.totalCents) {
    flags.push({ code: 'total_mismatch', message: `Line items add up to ${fmtCents(allSum)} but the quote's total is ${fmtCents(t.totalCents)}.`, lineIndexes: [] });
  }
  if (t.lineCount != null && t.lineCount !== goods.length) {
    flags.push({ code: 'line_count', message: `The quote states ${t.lineCount} lines but ${goods.length} were read.`, lineIndexes: [] });
  }
  if (t.subtotalCents == null && t.totalCents == null) {
    flags.push({ code: 'no_totals', message: 'This quote states no total to check against. Check every line.', lineIndexes: [] });
  }
  const low = idx(i => lines[i].confidence < LOW_CONFIDENCE);
  if (low.length) {
    flags.push({ code: 'low_confidence', message: 'These lines were hard to read. Check them.', lineIndexes: low });
  }
  return { ok: flags.every(f => f.code === 'low_confidence'), flags };
}
