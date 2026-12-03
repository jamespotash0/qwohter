import { describe, expect, it } from 'vitest';
import { sheetToDrafts, sifToDrafts } from '@shared/bid/sheet.ts';

describe('sifToDrafts', () => {
  it('reads records, joins options, prices net from list and discount', () => {
    const d = sifToDrafts('PN=632\nPD=Panel\nMC=HUF\nQT=14\nPL=2500.00\nS-=20\nOD=Fabric A\nOD=Seal B\nPN=ST-4\nPD=Track\nP1=10.00\n');
    expect(d).toHaveLength(2);
    expect(d[0]).toMatchObject({ partNumber: '632', netUnitCents: 200000, netExtCents: 2800000, options: ['Fabric A; Seal B'], source: { record: 1 } });
    expect(d[1].netUnitCents).toBe(1000);
  });
});

describe('sheetToDrafts', () => {
  it('guesses the mapping and flags missing fields', () => {
    const r = sheetToDrafts([['Qty', 'Description', 'Unit Cost'], ['2', 'Track', '$1,000.00']]);
    expect(r.drafts).toHaveLength(1);
    expect(r.drafts[0].netExtCents).toBe(200000);
    expect(r.missing).toEqual(['manufacturer_name']);
  });
  it('skips blank rows', () => {
    expect(sheetToDrafts([['Qty', 'Description', 'Unit Cost'], ['2', 'Track', '5'], ['', '', '']]).drafts).toHaveLength(1);
  });
  it('reports a headerless sheet with no saved mapping instead of guessing', () => {
    expect(sheetToDrafts([['2', 'Track', '5']])).toEqual({
      drafts: [], mapping: {}, hasHeader: false, missing: ['manufacturer_name', 'description'],
    });
  });
});
