// Inline change vs a prior period: arrow + percent in status ink, comparison label in muted text.
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface TrendBadgeProps {
  value: number;
  direction: 'up' | 'down' | 'neutral';
  unit?: string; // defaults to "%"; " pts" for a change between two percentages
  label?: string; // e.g., "vs last month"
}

const tone = {
  up: 'text-[var(--status-won-text)]',
  down: 'text-[var(--status-lost-text)]',
  neutral: 'text-[var(--content-muted-text)]',
};

const icons = { up: ArrowUpRight, down: ArrowDownRight, neutral: Minus };

export const TrendBadge = ({ value, direction, unit = '%', label }: TrendBadgeProps) => {
  const Icon = icons[direction];
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-sm tabular-nums">
      <span className={cn('inline-flex items-center gap-0.5 font-medium', tone[direction])}>
        <Icon className="h-3.5 w-3.5" aria-hidden />
        {Math.abs(value).toFixed(1)}{unit}
      </span>
      {label && <span className="text-[var(--content-muted-text)]">{label}</span>}
    </span>
  );
};
