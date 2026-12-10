import { describe, expect, it } from 'vitest';
import { lockedDetail } from '@/components/features/bids/lockedDetail';
import type { BidDetail } from '@/services/bidsService';
import { snapshotFrom, type LineRow } from '@shared/bid/snapshot.ts';

const line = (id: string, over = {}) => ({
  id, variation_id: 'a', manufacturer: 'Northgate', part_number: id, description: `Wall ${id}`, options: ['STC 50'], tag: null, product_type: null, spec_section: null,
  quantity: 1, unit: 'EA', net_unit_cents: 1000, net_ext_cents: 1000, category: 'product', status: 'ok', removed_at: null, created_at: '2026-12-01', line_no: 1, ...over,
}) as LineRow;
const variation = (id: string, sort: number, over = {}) => ({ id, name: id, sort, status: 'active', ...over });

const signedLines = [line('1'), line('2', { line_no: 2 })];
const snapshot = snapshotFrom([variation('a', 0), variation('b', 1)], signedLines);
const detail = (status: string, over = {}) => ({
  bid: { status, current_version_id: 'v1', won_variation_id: 'a' }, versions: [{ id: 'v1', snapshot }],
  // Since signing: line 1 repriced, line 2 removed, line 3 added, "a" renamed and archived, "c" added.
  lines: [line('1', { net_ext_cents: 9999 }), line('3')],
  variations: [variation('a', 0, { name: 'Renamed', status: 'archived' }), variation('b', 1), variation('c', 2)], ...over,
}) as unknown as BidDetail;

describe('lockedDetail', () => {
  it('shows the signed lines and variations, whatever changed since', () => {
    const shown = lockedDetail(detail('Won'));
    expect(snapshotFrom(shown.variations, shown.lines)).toEqual(snapshot);
    expect(shown.variations.filter(v => v.status !== 'archived').map(v => v.name)).toEqual(['a', 'b']);
  });

  it('leaves open and never-priced proposals alone', () => {
    const open = detail('Submitted'), unpriced = detail('Rejected', { versions: [] });
    expect(lockedDetail(open)).toBe(open);
    expect(lockedDetail(unpriced)).toBe(unpriced);
  });
  it('shows the live lines while a change order is open', () => {
    const open = { ...detail('Won'), changeOrder: { id: 'co', title: 'Door', change_order_number: null, from_version_id: 'v1' } };
    expect(lockedDetail(open)).toBe(open);
  });
});
