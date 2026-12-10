import { describe, expect, it } from 'vitest';
import { splitUnit, withUnit } from './addressUnit';

describe('address units', () => {
  it.each([
    ['123 Main St Suite 400', 'Suite 400'],
    ['123 Main St, Ste. 4B', 'Ste. 4B'],
    ['500 Broad St Room 12', 'Room 12'],
    ['500 Broad St, 3rd Floor', '3rd Floor'],
    ['500 Broad St Floor 3', 'Floor 3'],
    ['500 Broad St #210', '#210'],
  ])('finds the unit in %s', (text, unit) => {
    const r = splitUnit(text);
    expect(r.unit).toBe(unit);
    expect(r.search).toMatch(/^\d+ \w+ St$/);
  });

  it.each(['123 Main St', '12 Unity Rd, Orlando, Florida', '9 Floor Rd', '40 Roomy Ln'])('leaves %s alone', (text) => {
    expect(splitUnit(text)).toEqual({ search: text, unit: '' });
  });

  it('takes a lettered suite', () => {
    expect(splitUnit('123 Main St Suite A').unit).toBe('Suite A');
  });

  it('puts the unit after the street', () => {
    expect(withUnit('123 Main Street, Newark, NJ 07102', 'Suite 400')).toBe('123 Main Street, Suite 400, Newark, NJ 07102');
    expect(withUnit('123 Main Street, Newark, NJ 07102', '')).toBe('123 Main Street, Newark, NJ 07102');
  });
});
