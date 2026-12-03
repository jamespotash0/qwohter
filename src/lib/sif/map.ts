/**
 * Specification column mapping
 *
 * Turns parsed rows into order lines, given which column means what.
 *
 * The mapping is explicit rather than inferred-and-trusted. A guess is offered
 * from the header names, because most exports use recognisable labels and
 * confirming a good guess is fast — but the import screen always shows it, and
 * a wrong guess on `list price` versus `net price` is the difference between a
 * job that makes money and one that does not.
 *
 * `manufacturer` and `description` are the only fields an order line genuinely
 * cannot do without. Everything else is optional, because specification exports
 * vary wildly in what they carry and refusing a file for a missing column a
 * dealer does not use would make the importer useless.
 */

import type { MaterializedOrderLine } from '@/lib/pricing/materialize';
import { round2 } from '@/lib/pricing/calculate';

import { cell, parseNumber, type ColumnMapping } from '@shared/sif/columns.ts';

export {
  REQUIRED_FIELDS,
  HEADER_HINTS,
  guessMapping,
  missingRequired,
  parseNumber,
  type MappableField,
  type ColumnMapping,
} from '@shared/sif/columns.ts';

export interface MapOptions {
  /**
   * Applied when a row carries a list price but no cost and no discount. A
   * dealer importing a spec priced at list needs *something*, and this is the
   * one number they can supply for the whole file.
   */
  fallbackDiscountPercent?: number;
  /** Area for rows whose file carries no area column. */
  defaultArea?: string | null;
  /**
   * Markup applied to every line, as a percentage. A specification tool exports
   * what the product costs, never what the dealer sells it for, so a file that
   * imports without one quotes at cost. Zero is a legitimate answer — a dealer
   * who marks up per section afterwards wants exactly that — but it has to be
   * a decision somebody made rather than a default nobody saw.
   */
  markupPercent?: number;
}

export interface MapResult {
  lines: MaterializedOrderLine[];
  /** Rows that produced nothing, with why — never silently dropped. */
  rejected: { rowNumber: number; reason: string }[];
}

/**
 * Turn mapped rows into order lines.
 *
 * Cost resolution, in order of what the file actually said:
 *   1. an explicit cost column
 *   2. list price less a discount the file carried
 *   3. list price less a discount the importer was given
 *
 * If none of those apply the cost is 0 and the row says so in `rejected` —
 * a line imported at zero cost reads as pure margin and is the single most
 * expensive thing an importer can do quietly.
 */
export function rowsToOrderLines(
  rows: string[][],
  mapping: ColumnMapping,
  options: MapOptions = {}
): MapResult {
  const lines: MaterializedOrderLine[] = [];
  const rejected: MapResult['rejected'] = [];

  rows.forEach((row, index) => {
    const rowNumber = index + 1;

    const manufacturer = cell(row, mapping.manufacturer_name);
    const description =
      cell(row, mapping.description) ?? cell(row, mapping.model_number);

    if (!description) {
      rejected.push({ rowNumber, reason: 'No description or model number' });
      return;
    }

    const quantity = parseNumber(cell(row, mapping.quantity)) ?? 1;
    if (quantity <= 0) {
      rejected.push({ rowNumber, reason: `Quantity is ${quantity}` });
      return;
    }

    const listPrice = parseNumber(cell(row, mapping.list_price));
    const explicitCost = parseNumber(cell(row, mapping.unit_cost));
    const fileDiscount = parseNumber(cell(row, mapping.dealer_discount_percent));
    const discount = fileDiscount ?? options.fallbackDiscountPercent ?? null;

    let unitCost = 0;
    let pricingMode: 'cost_up' | 'list_down' = 'cost_up';
    let discountPercent: number | null = null;

    if (explicitCost !== null) {
      unitCost = explicitCost;
    } else if (listPrice !== null && discount !== null) {
      pricingMode = 'list_down';
      discountPercent = discount;
      unitCost = round2(listPrice * (1 - discount / 100));
    } else if (listPrice !== null) {
      // Priced at list with no discount known. Recorded honestly rather than
      // guessed at, and flagged so somebody supplies the multiplier.
      pricingMode = 'list_down';
      unitCost = listPrice;
      rejected.push({
        rowNumber,
        reason: 'List price with no discount — imported at list, cost is wrong',
      });
    } else {
      rejected.push({ rowNumber, reason: 'No price of any kind — cost is 0' });
    }

    lines.push({
      line_number: lines.length + 1,
      area: cell(row, mapping.area) ?? options.defaultArea ?? null,
      spec_phase: cell(row, mapping.spec_phase),
      manufacturer_name: manufacturer,
      series_name: cell(row, mapping.series_name),
      model_number: cell(row, mapping.model_number),
      description,
      option_string: cell(row, mapping.option_string),
      quantity,
      pricing_mode: pricingMode,
      // Purchasable by default: a specification file describes product. Labor
      // and freight are added by the dealer, not exported by the spec tool.
      fulfillment_type: 'purchase',
      list_price: listPrice,
      dealer_discount_percent: discountPercent,
      unit_cost: unitCost,
      sell_rule: null,
      markup_type: 'percent',
      markup_value: options.markupPercent ?? 0,
      discount_type: null,
      discount_value: null,
      sell_price: parseNumber(cell(row, mapping.sell_price)) ?? 0,
      is_taxable: false,
      source_line_number:
        parseNumber(cell(row, mapping.source_line_number)) ?? rowNumber,
      source_proposal_line_id: null,
    });
  });

  return { lines, rejected };
}
