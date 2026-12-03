import { describe, expect, it } from 'vitest';
import { isBidLocked } from '@shared/bid/lock.ts';

describe('isBidLocked', () => {
  it('locks lost always and won unless a change order is open', () => {
    expect(isBidLocked('lost', true)).toBe(true);
    expect(isBidLocked('won', false)).toBe(true);
    expect(isBidLocked('won', true)).toBe(false);
    expect(isBidLocked('draft', false)).toBe(false);
    expect(isBidLocked('sent', false)).toBe(false);
  });
});
