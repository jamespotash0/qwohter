/**
 * Free-text delivery and install lines, from what someone typed.
 *
 * Shared by shipments, receipts and work orders: a description and a quantity
 * (receipts add damage). Blank or zero rows are dropped, never saved.
 */

export interface LineEntry {
  description: string;
  quantity: string;
  damaged?: string;
}

const qty = (value: string | undefined): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export interface CleanLine {
  description: string;
  quantity: number;
  quantity_damaged: number;
}

export const cleanLines = (entries: LineEntry[]): CleanLine[] =>
  entries
    .map(e => ({
      description: e.description.trim(),
      quantity: qty(e.quantity),
      quantity_damaged: qty(e.damaged),
    }))
    .filter(l => l.description && (l.quantity > 0 || l.quantity_damaged > 0));

export interface LineTotals {
  quantity: number;
  damaged: number;
  lineCount: number;
}

export const sumLines = (entries: LineEntry[]): LineTotals =>
  cleanLines(entries).reduce(
    (t, l) => ({
      quantity: t.quantity + l.quantity,
      damaged: t.damaged + l.quantity_damaged,
      lineCount: t.lineCount + 1,
    }),
    { quantity: 0, damaged: 0, lineCount: 0 }
  );

/**
 * Whether a shipment can be saved at all.
 *
 * A carrier with an API needs a number — there is nothing to watch otherwise,
 * and a row that silently never gets polled is worse than a refused save. An
 * own truck needs none, because there is nothing to give and forcing the field
 * is how "N/A" ends up in a tracking column.
 */
export const canSaveShipment = (input: {
  carrierCode: string | null;
  trackingNumber: string;
  proNumber: string;
  isManual: boolean;
}): boolean => {
  if (!input.carrierCode) return false;
  if (input.isManual) return true;
  return !!(input.trackingNumber.trim() || input.proNumber.trim());
};
