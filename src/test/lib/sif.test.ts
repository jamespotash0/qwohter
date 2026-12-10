// Spec file parsing: an option string containing commas must survive; splitting it builds the wrong product.

import { describe, it, expect } from 'vitest';
import {
  splitLine,
  detectDelimiter,
  looksLikeHeader,
  parseSpecFile,
} from '@shared/sif/parse.ts';

describe('splitLine', () => {
  it('keeps a quoted option string intact', () => {
    // The expensive one: "48W, 30D, LH" is one field. Split it and the factory
    // builds a different desk.
    const fields = splitLine('Steelcase,OL-6030,"48W, 30D, LH",4', ',');
    expect(fields).toEqual(['Steelcase', 'OL-6030', '48W, 30D, LH', '4']);
  });

  it('reads a doubled quote as a literal quote', () => {
    expect(splitLine('a,"36"" wide",c', ',')).toEqual(['a', '36" wide', 'c']);
  });

  it('preserves empty trailing fields', () => {
    expect(splitLine('a,b,,', ',')).toEqual(['a', 'b', '', '']);
  });

  it('trims surrounding whitespace but not inner', () => {
    expect(splitLine(' a , b c ,d', ',')).toEqual(['a', 'b c', 'd']);
  });
});

describe('detectDelimiter', () => {
  it('picks tabs over commas when commas are inside prose', () => {
    // A naive frequency count would choose the comma here and destroy the file.
    const lines = [
      'Mfg\tPart\tDescription\tQty',
      'Steelcase\t453A\tTask chair, height adjustable, arms\t400',
      'Haworth\tCM-42\tStorage tower, 4 shelf, locking\t60',
    ];
    expect(detectDelimiter(lines)).toBe('\t');
  });

  it('picks commas for a plain CSV', () => {
    expect(
      detectDelimiter(['Mfg,Part,Qty', 'Steelcase,453A,400', 'Haworth,CM-42,60'])
    ).toBe(',');
  });

  it('picks pipes when the file uses them', () => {
    expect(
      detectDelimiter(['Mfg|Part|Qty', 'Steelcase|453A|400', 'Haworth|CM-42|60'])
    ).toBe('|');
  });
});

describe('looksLikeHeader', () => {
  it('recognises labels', () => {
    expect(looksLikeHeader(['Manufacturer', 'Part', 'Qty', 'List Price'])).toBe(true);
  });

  it('recognises a data row by its numbers', () => {
    expect(looksLikeHeader(['Steelcase', '453A-5S2', '400', '1000.00'])).toBe(false);
  });

  it('is not fooled by an empty row', () => {
    expect(looksLikeHeader(['', '', ''])).toBe(false);
  });
});

describe('parseSpecFile', () => {
  const file = [
    'Riverside HQ — Specification export',
    '',
    'Manufacturer,Series,Part Number,Description,Options,Area,Qty,List Price,Discount %',
    'Steelcase,Series 1,453A-5S2,Task Chair,"Arms, casters, black",Open Plan,400,1000.00,55',
    'Steelcase,Ology,OL-6030,Height-Adjust Desk,"60W, 30D",Private Offices,120,2400.00,56',
    'Haworth,Compose,CM-4218,Storage Tower,,Collaboration,60,1500.00,48',
  ].join('\n');

  it('finds the header row and the data below it', () => {
    const parsed = parseSpecFile(file);
    expect(parsed.hasHeaderRow).toBe(true);
    expect(parsed.headers[0]).toBe('Manufacturer');
    expect(parsed.rows).toHaveLength(3);
  });

  it('skips a preamble line rather than treating it as a record', () => {
    const parsed = parseSpecFile(file);
    expect(parsed.skipped.map(s => s.text)).toContain(
      'Riverside HQ — Specification export'
    );
  });

  it('keeps commas inside the options column', () => {
    const parsed = parseSpecFile(file);
    expect(parsed.rows[0]![4]).toBe('Arms, casters, black');
  });

  it('handles a file with no header row', () => {
    const parsed = parseSpecFile('Steelcase,453A,400\nHaworth,CM-42,60');
    expect(parsed.hasHeaderRow).toBe(false);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.headers[0]).toBe('Column 1');
  });

  it('returns empty rather than throwing on an empty file', () => {
    expect(parseSpecFile('   \n\n').rows).toEqual([]);
  });

  it('pads a short row instead of dropping real product', () => {
    const parsed = parseSpecFile('A,B,C,D\n1,2,3,4\n5,6');
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[1]).toEqual(['5', '6', '', '']);
  });
});
