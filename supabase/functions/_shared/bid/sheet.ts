// Structured quote files (delimited, SIF) to bid line drafts.
import { cell, guessMapping, missingRequired, parseNumber } from '../sif/columns.ts';
import type { ColumnMapping, MappableField } from '../sif/columns.ts';
import { looksLikeHeader } from '../sif/parse.ts';
import { extCents, roundHalfAway, toCents } from './money.ts';
import { chargeCategory } from './charges.ts';
import type { LineDraft } from './types.ts';

// Classic SIF: CODE=VALUE per line, a new record at each PN=.
export function parseSifRecords(text: string): { headers: string[]; rows: string[][] } {
  const headers: string[] = [];
  const records: Map<string, string>[] = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const code = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (code === 'PN') records.push(new Map());
    const rec = records[records.length - 1];
    if (!rec) continue; // header lines before the first PN
    if (!headers.includes(code)) headers.push(code);
    const prev = rec.get(code);
    rec.set(code, prev === undefined ? value : `${prev}; ${value}`);
  }
  return { headers, rows: records.map(r => headers.map(h => r.get(h) ?? '')) };
}

export const SIF_COLUMNS: Record<string, MappableField> = {
  PN: 'model_number', PD: 'description', MC: 'manufacturer_name', MG: 'manufacturer_name',
  EC: 'manufacturer_name', QT: 'quantity', PL: 'list_price', 'S-': 'dealer_discount_percent',
  TG: 'area', OD: 'option_string', P1: 'unit_cost', NP: 'unit_cost',
};

// First header per field wins, so MC beats MG/EC when a record carries several.
export function sifMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  headers.forEach((h, i) => {
    const field = SIF_COLUMNS[h];
    if (field && mapping[field] === undefined) mapping[field] = i;
  });
  return mapping;
}

export function rowsToDrafts(rows: string[][], mapping: ColumnMapping, sourceKey: 'row' | 'record' = 'row'): LineDraft[] {
  const drafts: LineDraft[] = [];
  rows.forEach((row, i) => {
    const description = cell(row, mapping.description) ?? cell(row, mapping.model_number) ?? '';
    const listUnitCents = toCents(cell(row, mapping.list_price));
    const discountPct = parseNumber(cell(row, mapping.dealer_discount_percent));
    // Net beats list: take the stated cost, else derive it from list and discount.
    let unit = toCents(cell(row, mapping.unit_cost));
    if (unit === null && listUnitCents !== null) unit = roundHalfAway(listUnitCents * (1 - (discountPct ?? 0) / 100)) || 0;
    if (!description && unit === null) return;
    const option = cell(row, mapping.option_string);
    const quantity = parseNumber(cell(row, mapping.quantity)) ?? 1;
    const netExtCents = extCents(quantity, unit ?? 0);
    const partNumber = cell(row, mapping.model_number);
    drafts.push({
      manufacturer: cell(row, mapping.manufacturer_name), partNumber,
      description, options: option ? [option] : [], tag: cell(row, mapping.area), quantity, unit: null,
      listUnitCents, discountPct, netUnitCents: unit ?? 0, netExtCents,
      // No cost: confidence 0 flags it rather than letting a $0 line pass.
      category: chargeCategory({ description, partNumber, netExtCents }) ?? 'product', confidence: unit === null ? 0 : 1, source: { [sourceKey]: i + 1 },
    });
  });
  return drafts;
}

export function sheetToDrafts(rows: string[][], saved?: ColumnMapping): { drafts: LineDraft[]; mapping: ColumnMapping; missing: MappableField[]; hasHeader: boolean } {
  const hasHeader = rows.length > 0 && looksLikeHeader(rows[0]);
  // No positional guessing: wrong columns would show dealers wrong numbers.
  const mapping = saved ?? (hasHeader ? guessMapping(rows[0]) : {});
  return { drafts: rowsToDrafts(hasHeader ? rows.slice(1) : rows, mapping), mapping, missing: missingRequired(mapping), hasHeader };
}

export function sifToDrafts(text: string): LineDraft[] {
  const { headers, rows } = parseSifRecords(text);
  return rowsToDrafts(rows, sifMapping(headers), 'record');
}
