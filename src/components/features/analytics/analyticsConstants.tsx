// Shared chart styling for the analytics tabs. Colours are CSS tokens so dark mode swaps them.
import type { CSSProperties } from 'react';

// Fixed order; a chart with more categories folds the rest into "Other" (see foldToSlots).
export const SERIES = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];
export const CHART_NEUTRAL = 'var(--chart-neutral)';

// Proposal statuses keep the meaning their chips carry elsewhere: draft neutral, sent blue, won green.
export const STATUS_COLORS: Record<string, string> = {
  Draft: CHART_NEUTRAL,
  Submitted: 'var(--chart-2)',
  Won: 'var(--chart-5)',
  Rejected: 'var(--chart-1)',
};

export const CHART_TOOLTIP_STYLE: CSSProperties = {
  // index.css pins --card/--popover to light values in :root, so the shadcn tokens can't be trusted in dark.
  backgroundColor: 'var(--content-card-bg)',
  color: 'var(--content-body-text)',
  border: '1px solid var(--line)',
  borderRadius: 'calc(var(--radius) - 2px)',
  padding: '8px 12px',
  fontSize: 13,
  fontVariantNumeric: 'tabular-nums',
  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
};

export const TOOLTIP_LABEL_STYLE: CSSProperties = {
  color: 'var(--content-header-text)',
  fontWeight: 600,
  marginBottom: 4,
};

const tick = { fill: 'var(--content-muted-text)', fontSize: 12 };

export const gridProps = { stroke: 'var(--chart-grid)', vertical: false };
export const xAxisProps = { tick, tickLine: false, axisLine: { stroke: 'var(--line)' }, minTickGap: 8 };
export const yAxisProps = { tick, tickLine: false, axisLine: false, width: 56 };
export const tooltipProps = {
  contentStyle: CHART_TOOLTIP_STYLE,
  labelStyle: TOOLTIP_LABEL_STYLE,
  cursor: { fill: 'var(--accent-cream)', stroke: 'var(--line)' },
};

// Legend text wears text ink, not the series colour (Recharts' default).
export const legendProps = {
  iconType: 'circle' as const,
  iconSize: 8,
  wrapperStyle: { fontSize: 13, paddingTop: 8 },
  formatter: (value: string) => <span style={{ color: 'var(--content-body-text)' }}>{value}</span>,
};

// Pie slices get a surface-coloured ring so neighbours separate without relying on hue alone.
export const sliceStroke = { stroke: 'var(--content-card-bg)', strokeWidth: 2 };

export const currencyTick = (value: number) =>
  value >= 1_000_000 ? `$${(value / 1_000_000).toFixed(1)}M`
    : value >= 1_000 ? `$${(value / 1_000).toFixed(0)}k`
    : `$${value}`;

/** Keep the largest slices in their own slots; fold the tail into "Other" so no hue repeats. */
export const foldToSlots = <T extends object>(rows: T[], valueKey: keyof T, nameKey: keyof T): T[] => {
  const sorted = [...rows].sort((a, b) => Number(b[valueKey]) - Number(a[valueKey]));
  if (sorted.length <= SERIES.length) return sorted;
  const head = sorted.slice(0, SERIES.length - 1);
  const rest = sorted.slice(SERIES.length - 1).reduce((sum, r) => sum + Number(r[valueKey]), 0);
  return [...head, { ...sorted[0], [nameKey]: 'Other', [valueKey]: rest } as T];
};

/**
 * Create a monthly tooltip label formatter for charts that have fullDate in payload.
 */
export const createMonthlyLabelFormatter = (timePeriod: string) =>
  (label: string, payload: any[]) => {
    if (timePeriod === 'monthly' && payload && payload[0]?.payload?.fullDate) {
      const fullDate = payload[0].payload.fullDate;
      return new Intl.DateTimeFormat('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      }).format(new Date(fullDate));
    }
    return label;
  };
