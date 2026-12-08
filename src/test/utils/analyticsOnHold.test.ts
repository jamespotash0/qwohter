import { describe, expect, it } from 'vitest';
import type { Proposal } from '@/services/proposalsService';
import { calculatePipelineValue, calculateStatusBreakdown, wasSent } from '@/utils/analytics';

const p = (status: string, submitted_at: string | null = null) => ({ status, submitted_at, total_value: 100, is_main_version: true }) as Proposal;

describe('a proposal on hold', () => {
  it('still counts as sent if it was', () => {
    expect([p('On-Hold', '2026-12-01'), p('On-Hold'), p('Submitted'), p('Draft')].map(wasSent)).toEqual([true, false, true, false]);
  });
  it('has its own place in the breakdown and stays out of the open pipeline', () => {
    const all = [p('Draft'), p('Submitted'), p('On-Hold')];
    expect(calculateStatusBreakdown(all)).toEqual({ draft: 1, submitted: 1, onHold: 1, won: 0, rejected: 0 });
    expect(calculatePipelineValue(all)).toBe(200);
  });
});
