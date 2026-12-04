import { describe, expect, it } from 'vitest';
import { isBidLocked } from '@shared/bid/lock.ts';

describe('isBidLocked', () => {
  it('locks lost always and won unless a change order is open', () => {
    expect(isBidLocked('Rejected', true)).toBe(true);
    expect(isBidLocked('Won', false)).toBe(true);
    expect(isBidLocked('Won', true)).toBe(false);
    expect(isBidLocked('Draft', false)).toBe(false);
    expect(isBidLocked('Submitted', false)).toBe(false);
  });
});
