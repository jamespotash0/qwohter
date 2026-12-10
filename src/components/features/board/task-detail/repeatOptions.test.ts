import { describe, expect, it } from 'vitest';
import { repeatOptions } from './ReminderPicker';

describe('repeatOptions', () => {
  it('offers repeats only while days remain before the due date', () => {
    expect(repeatOptions('2026-12-20', '2026-12-20')).toEqual(['Once']);
    expect(repeatOptions('2026-12-18', '2026-12-20')).toEqual(['Once', 'Daily']);
    expect(repeatOptions('2026-12-01', '2026-12-20')).toEqual(['Once', 'Daily', 'Weekly']);
  });
  it('allows any repeat when the task has no due date', () => {
    expect(repeatOptions('2026-12-18', null)).toEqual(['Once', 'Daily', 'Weekly']);
  });
});
