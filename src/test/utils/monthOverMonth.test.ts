import { describe, expect, it } from 'vitest';
import type { Proposal } from '@/services/proposalsService';
import { pipelineByMonth, winRateByMonth } from '@/utils/analytics/monthOverMonth';

const now = new Date(2026, 11, 6);
const oct = new Date(2026, 9, 10).toISOString();
const nov = new Date(2026, 10, 10).toISOString();
const dec = new Date(2026, 11, 2).toISOString();
const p = (fields: Partial<Proposal>) => ({ created_at: oct, total_value: 100, ...fields }) as Proposal;

describe('month over month', () => {
  it('rates each month by decision date, ignoring stale dates from an earlier status', () => {
    const rows = [
      p({ status: 'Won', won_at: dec, rejected_at: nov }),
      p({ status: 'Won', won_at: nov }),
      p({ status: 'Rejected', rejected_at: nov }),
      p({ status: 'Won', won_at: oct }),
    ];
    expect(winRateByMonth(rows, now)).toEqual({ current: 100, previous: 50 });
  });

  it('has no win rate for a month with no decisions', () => {
    expect(winRateByMonth([p({ status: 'Draft' })], now)).toEqual({ current: null, previous: null });
  });

  it('compares the open pipeline with what was open when the month began', () => {
    const rows = [
      p({ status: 'Submitted' }),
      p({ status: 'Draft', created_at: dec, total_value: 50 }),
      p({ status: 'Won', won_at: dec, total_value: 200 }),
      p({ status: 'Rejected', rejected_at: nov, total_value: 400 }),
      p({ status: 'Won', total_value: 800 }),
    ];
    expect(pipelineByMonth(rows, now)).toEqual({ current: 150, previous: 300 });
  });
});
