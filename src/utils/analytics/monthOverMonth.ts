// Month-over-month headline numbers for the Analytics overview.
import type { Proposal } from '@/services/proposalsService';
import { startOfMonth, subMonths } from 'date-fns';
import { calculateWinRate, filterMainVersionProposals } from './coreCalculations';
import { calculatePipelineValue } from './velocityCalculations';

export interface MonthOverMonth {
  current: number | null;
  previous: number | null;
}

const decidedAt = (p: Proposal) =>
  p.status === 'Won' ? p.won_at : p.status === 'Rejected' ? p.rejected_at : null;

/** Win rate of proposals decided this month and last; null when nothing was decided. */
export const winRateByMonth = (proposals: Proposal[], now = new Date()): MonthOverMonth => {
  const thisMonth = startOfMonth(now);
  const lastMonth = subMonths(thisMonth, 1);
  const rate = (from: Date, to?: Date) => {
    const decided = filterMainVersionProposals(proposals).filter((p) => {
      const at = decidedAt(p);
      return !!at && new Date(at) >= from && (!to || new Date(at) < to);
    });
    return decided.length ? calculateWinRate(decided) : null;
  };
  return { current: rate(thisMonth), previous: rate(lastMonth, thisMonth) };
};

/**
 * Open pipeline now vs when this month began.
 * ponytail: no value or status history, so the past figure uses today's prices and latest decision; snapshot monthly if it must be exact.
 */
export const pipelineByMonth = (proposals: Proposal[], now = new Date()): MonthOverMonth => {
  const monthStart = startOfMonth(now);
  const previous = filterMainVersionProposals(proposals)
    .filter((p) => {
      if (!p.created_at || new Date(p.created_at) >= monthStart) return false;
      if (p.status === 'Draft' || p.status === 'Submitted') return true;
      const at = decidedAt(p);
      return !!at && new Date(at) >= monthStart;
    })
    .reduce((sum, p) => sum + (p.total_value ?? 0), 0);
  return { current: calculatePipelineValue(proposals), previous };
};
