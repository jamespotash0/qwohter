import { describe, expect, it } from 'vitest';
import { chargeCategory } from '@shared/bid/charges.ts';
import { rowsToDrafts, sifToDrafts } from '@shared/bid/sheet.ts';

const c = (description: string, netExtCents = 10_000, partNumber: string | null = null) => chargeCategory({ description, partNumber, netExtCents });

describe('chargeCategory', () => {
  it('recognises charges that are the whole description', () => {
    expect(c('Freight')).toBe('freight');
    expect(c('Shipping & handling')).toBe('freight');
    expect(c('Fuel surcharge')).toBe('freight');
    expect(c('Sales tax 8.25%')).toBe('tax');
    expect(c('Crating fee')).toBe('fee');
    expect(c('Dealer discount 40%')).toBe('fee');
    expect(c('Installation')).toBe('labor');
    expect(c('FREIGHT', 10_000, 'FREIGHT')).toBe('freight');
  });

  it('leaves products alone when the word is merely in the description', () => {
    for (const d of ['Freight elevator door panel', 'Tax-exempt tack board', 'Discount rack', 'Delivery cart', 'Sales counter', 'Credit union sign', 'Door']) {
      expect(c(d)).toBeNull();
    }
    expect(c('Freight', 10_000, '632-A')).toBeNull();
    expect(c('')).toBeNull();
  });

  it('keeps a credit a product, so markup applies to what is left, unless it is a freight or tax credit', () => {
    expect(c('Dealer discount 40% off list', -3_517_800)).toBe('product');
    expect(c('Deduct: omit Door 103', -500_000)).toBe('product');
    expect(c('Credit for damaged door', -5_000, '632')).toBe('product');
    expect(c('Sales tax', -100)).toBe('tax');
    expect(c('Freight allowance', -100)).toBe('freight');
  });

  it('needs a word that names a charge, not just qualifiers', () => {
    for (const d of ['Crate 48', 'Allowance', 'List', 'Trade', 'Dealer', 'Sales', 'Cost']) expect(c(d)).toBeNull();
    expect(c('Crating')).toBe('fee');
  });

  it('lets a charge code, but not a real part number, protect nothing', () => {
    for (const pn of ['TAX01', 'INST', 'FRT-1']) expect(c(pn === 'TAX01' ? 'Sales tax' : pn === 'INST' ? 'Installation' : 'Freight', 10_000, pn)).not.toBeNull();
    expect(c('Freight', 10_000, 'M900')).toBeNull();
    expect(c('Freight', 10_000, '632-A')).toBeNull();
  });
});

describe('imports use it', () => {
  const rows = [['632', 'Door', '1', '1000.00'], ['', 'Freight', '1', '250.00'], ['', 'Sales tax 8.25%', '1', '99.00'], ['', 'Dealer discount 40% off list', '1', '-500.00']];
  const mapping = { model_number: 0, description: 1, quantity: 2, unit_cost: 3 };

  it('files spreadsheet rows by kind', () => {
    expect(rowsToDrafts(rows, mapping).map((d) => d.category)).toEqual(['product', 'freight', 'tax', 'product']);
  });
  it('files SIF records by kind', () => {
    const d = sifToDrafts('PN=632\nPD=Door\nQT=1\nP1=1000\nPN=\nPD=Freight\nQT=1\nP1=250\n');
    expect(d.map((x) => x.category)).toEqual(['product', 'freight']);
  });
});
