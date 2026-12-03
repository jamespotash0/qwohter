// Column mapping for spec/quote files: header guessing and number parsing.

/** Every order-line field an import can populate. */
export type MappableField =
  | 'manufacturer_name'
  | 'series_name'
  | 'model_number'
  | 'description'
  | 'option_string'
  | 'area'
  | 'spec_phase'
  | 'quantity'
  | 'list_price'
  | 'dealer_discount_percent'
  | 'unit_cost'
  | 'sell_price'
  | 'source_line_number';

/** Column index per field. Absent means the file does not carry it. */
export type ColumnMapping = Partial<Record<MappableField, number>>;

export const REQUIRED_FIELDS: MappableField[] = ['manufacturer_name', 'description'];

/**
 * Header labels seen in the wild, most specific first.
 *
 * Order matters: 'list price' must be tested before 'price', or a file with
 * both columns maps the wrong one and every margin downstream is wrong.
 */
export const HEADER_HINTS: [MappableField, RegExp[]][] = [
  ['list_price', [/\blist\s*(price|amt|amount)?\b/i, /\blist\b/i]],
  ['unit_cost', [/\b(net|dealer|unit)\s*(cost|price)\b/i, /\bcost\b/i]],
  ['sell_price', [/\b(sell|extended\s*sell|customer)\s*(price|total)?\b/i]],
  ['dealer_discount_percent', [/\b(disc(ount)?|multiplier)\b.*%?/i]],
  ['manufacturer_name', [/\b(manufacturer|mfg|mfr|vendor|catalog|brand)\b/i]],
  ['series_name', [/\bseries\b/i, /\bproduct\s*line\b/i]],
  ['model_number', [/\b(model|part|catalog)\s*(number|no|#)\b/i, /\bpart\b/i, /\bsku\b/i]],
  ['option_string', [/\boptions?\b/i, /\bconfig(uration)?\b/i, /\bspecification\s*string\b/i]],
  ['area', [/\b(area|room|location|zone)\b/i, /\btag\b/i]],
  ['spec_phase', [/\bphase\b/i]],
  ['quantity', [/\b(qty|quantity)\b/i]],
  ['description', [/\bdescription\b/i, /\bdesc\b/i, /\bproduct\b/i]],
  ['source_line_number', [/\b(line|item)\s*(number|no|#)\b/i, /^line$/i]],
];

/**
 * A first guess at the mapping from header labels.
 *
 * Each column is claimed at most once, and each field claims at most one
 * column, so a file with both "List Price" and "Price" cannot map both to the
 * same field and quietly overwrite one.
 */
export function guessMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const takenColumns = new Set<number>();

  for (const [field, patterns] of HEADER_HINTS) {
    if (mapping[field] !== undefined) continue;
    for (const pattern of patterns) {
      const index = headers.findIndex(
        (header, i) => !takenColumns.has(i) && pattern.test(header)
      );
      if (index >= 0) {
        mapping[field] = index;
        takenColumns.add(index);
        break;
      }
    }
  }

  return mapping;
}

/** Which required fields the mapping is still missing. */
export function missingRequired(mapping: ColumnMapping): MappableField[] {
  return REQUIRED_FIELDS.filter(field => mapping[field] === undefined);
}

/** Trimmed cell, or null when blank. */
export const cell = (row: string[], index?: number): string | null => {
  if (index === undefined) return null;
  const value = row[index]?.trim();
  return value === undefined || value.length === 0 ? null : value;
};

/**
 * A number from a spec-file cell, or null.
 *
 * Strips currency symbols, thousands separators, and trailing percent signs,
 * and reads parenthesised values as negative — all of which appear in exports
 * that were shaped for a spreadsheet rather than for a machine.
 */
export function parseNumber(raw: string | null): number | null {
  if (raw === null) return null;
  const negative = /^\(.*\)$/.test(raw.trim());
  const cleaned = raw.replace(/[()$,\s%]/g, '');
  if (cleaned.length === 0) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}
