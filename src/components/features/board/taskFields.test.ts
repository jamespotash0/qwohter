import { describe, expect, it } from 'vitest';
import { dueInfo } from './taskFields';

const today = new Date(2026, 11, 10, 15, 0);

describe('dueInfo', () => {
  it('reads plain dates, not countdowns', () => {
    expect(dueInfo('2026-12-22', today).label).toBe('Dec 22, 2026');
    expect(dueInfo('2026-12-10', today).label).toBe('Today');
    expect(dueInfo('2026-12-11', today).label).toBe('Tomorrow');
  });
  it('counts late days by calendar day', () => {
    expect(dueInfo('2026-12-09', today).label).toBe('1 day overdue');
    expect(dueInfo('2026-12-07', today).label).toBe('3 days overdue');
  });
});
