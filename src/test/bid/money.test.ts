import { describe, expect, it } from 'vitest';
import { extCents, fmtCents, pct1, toCents } from '@shared/bid/money.ts';

describe('money', () => {
  it('parses to cents', () => {
    expect(toCents('$1,234.5')).toBe(123450);
    expect(toCents('(12.00)')).toBe(-1200);
    expect(toCents(0.125)).toBe(13);
    expect(toCents(-0.125)).toBe(-13);
    expect(toCents('')).toBeNull();
    expect(toCents('n/a')).toBeNull();
    expect(toCents(null)).toBeNull();
  });
  it('formats', () => {
    expect(fmtCents(123450)).toBe('$1,234.50');
    expect(fmtCents(-1200)).toBe('−$12.00');
    expect(extCents(2.5, 1234.56)).toBe(3086);
    expect(pct1(0.22264)).toBe('22.3%');
  });
  it('rounds extended cents half away from zero', () => {
    expect(extCents(0.5, -1001)).toBe(-501);
    expect(extCents(0.5, 1001)).toBe(501);
    expect(Object.is(extCents(0, -5), 0)).toBe(true);
  });
});
