// Overview tab: four headline numbers, value quoted, revenue and profit, win rate, status mix.
import { useState, useMemo, type ReactElement } from 'react';
import type { Proposal } from '@/services/proposalsService';
import { KPICard } from '@/components/analytics';
import { EnhancedChartCard } from '@/components/analytics/EnhancedChartCard';
import type { TimePeriod } from '@/utils/analytics/coreCalculations';
import {
  generateAnalyticsSummary,
  formatCurrency,
  calculateWinRate,
  filterMainVersionProposals,
  calculateTotalsOverTime,
  calculateWonRejectedOverTime,
  makeTotalsCumulative,
  calculatePercentageChange,
  getTrendDirection,
  winRateByMonth,
  pipelineByMonth,
} from '@/utils/analytics';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  ComposedChart, Bar, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import {
  SERIES, CHART_NEUTRAL, STATUS_COLORS, currencyTick, createMonthlyLabelFormatter,
  gridProps, xAxisProps, yAxisProps, tooltipProps, legendProps, sliceStroke,
} from './analyticsConstants';
import { trackEvent } from '@/lib/analytics';

interface AnalyticsOverviewTabProps {
  proposals: Proposal[];
}

const nameMap: Record<string, string> = {
  totalValueQuoted: 'Value quoted',
  avgProposalValue: 'Avg per proposal',
  revenue: 'Revenue',
  grossProfit: 'Gross profit',
  winRate: 'Win rate',
  winRateTrend: 'Trend',
};

const currencyTooltip = (value: number, name: string) => [formatCurrency(value), nameMap[name] || name];
const percentTooltip = (value: number, name: string) => [`${value.toFixed(1)}%`, nameMap[name] || name];

/** Least-squares fit; returns the fitted y for each index. */
const linearRegression = (values: number[]): number[] => {
  const n = values.length;
  if (n < 2) return values.map(() => values[0] ?? 0);
  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
  for (let i = 0; i < n; i++) {
    const y = values[i] ?? 0;
    sumX += i; sumY += y; sumXY += i * y; sumX2 += i * i;
  }
  const denom = n * sumX2 - sumX * sumX;
  if (denom === 0) return values.map(() => sumY / n);
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  return values.map((_, i) => Math.max(0, intercept + slope * i));
};

type ChartId = 'value-quoted' | 'revenue' | 'win-rate';

export const AnalyticsOverviewTab = ({ proposals }: AnalyticsOverviewTabProps) => {
  const [quotedPeriod, setQuotedPeriod] = useState<TimePeriod>('monthly');
  const [quotedOffset, setQuotedOffset] = useState(0);
  const [revenuePeriod, setRevenuePeriod] = useState<TimePeriod>('monthly');
  const [revenueOffset, setRevenueOffset] = useState(0);
  const [winRatePeriod, setWinRatePeriod] = useState<TimePeriod>('monthly');
  const [winRateOffset, setWinRateOffset] = useState(0);
  const [enlargedChart, setEnlargedChart] = useState<ChartId | null>(null);

  const mainVersionProposals = useMemo(() => filterMainVersionProposals(proposals), [proposals]);
  const analytics = useMemo(() => generateAnalyticsSummary(mainVersionProposals, 'monthly'), [mainVersionProposals]);

  const winRate = useMemo(() => winRateByMonth(mainVersionProposals), [mainVersionProposals]);
  const pipeline = useMemo(() => pipelineByMonth(mainVersionProposals), [mainVersionProposals]);
  // Points, not percent: 50% to 60% is +10 pts. No badge without both months.
  const winRateChange = winRate.current !== null && winRate.previous !== null ? winRate.current - winRate.previous : null;
  const pipelineChange = pipeline.previous ? calculatePercentageChange(pipeline.current ?? 0, pipeline.previous) : null;

  const valueQuotedData = useMemo(() => {
    const raw = calculateTotalsOverTime(mainVersionProposals, quotedPeriod, 12, quotedOffset);
    return raw.map(d => ({
      ...d,
      avgProposalValue: d.proposalCount > 0 ? d.totalValueQuoted / d.proposalCount : 0,
    }));
  }, [mainVersionProposals, quotedPeriod, quotedOffset]);

  const revenueData = useMemo(() => {
    const raw = calculateTotalsOverTime(mainVersionProposals, revenuePeriod, 12, revenueOffset);
    return makeTotalsCumulative(raw);
  }, [mainVersionProposals, revenuePeriod, revenueOffset]);

  // Running rate: wins so far / decisions so far, with a fitted trend.
  const winRateData = useMemo(() => {
    const raw = calculateWonRejectedOverTime(mainVersionProposals, winRatePeriod, 12, winRateOffset);
    let won = 0;
    let decided = 0;
    const withRate = raw.map(d => {
      won += d.wonCount;
      decided += d.wonCount + d.rejectedCount;
      return { ...d, winRate: decided > 0 ? (won / decided) * 100 : 0 };
    });
    const trend = linearRegression(withRate.map(d => d.winRate));
    return withRate.map((d, i) => ({ ...d, winRateTrend: Math.min(100, trend[i] ?? 0) }));
  }, [mainVersionProposals, winRatePeriod, winRateOffset]);

  const statusData = useMemo(() => [
    { name: 'Draft', value: analytics.statusBreakdown.draft },
    { name: 'Submitted', value: analytics.statusBreakdown.submitted },
    { name: 'On-Hold', value: analytics.statusBreakdown.onHold },
    { name: 'Won', value: analytics.statusBreakdown.won },
    { name: 'Rejected', value: analytics.statusBreakdown.rejected },
  ].filter(item => item.value > 0), [analytics.statusBreakdown]);
  const statusTotal = statusData.reduce((sum, s) => sum + s.value, 0);

  const quotedEmpty = valueQuotedData.every(d => !d.totalValueQuoted);
  const revenueEmpty = revenueData.every(d => !d.revenue && !d.grossProfit);
  const winRateEmpty = winRateData.every(d => !d.wonCount && !d.rejectedCount);

  const handleExport = (chartName: string) => {
    console.log(`Exporting ${chartName} data...`);
  };

  const handleEnlarge = (chart: ChartId) => {
    trackEvent('analytics_chart_enlarged', { chart, tab: 'overview' });
    setEnlargedChart(chart);
  };

  const trackPeriod = (chart: string, period: TimePeriod) => {
    trackEvent('analytics_time_period_changed', { chart, period });
  };

  const margin = { left: 0, right: 8, top: 8, bottom: 0 };

  // Each chart renders the same in the card and the enlarged dialog; big adds point markers.
  const charts: Record<ChartId, { title: string; subtitle: string; empty: boolean; emptyText: string; period: TimePeriod; offset: number; setPeriod: (p: TimePeriod) => void; setOffset: (o: number) => void; render: (big: boolean) => ReactElement }> = {
    'value-quoted': {
      title: 'Total Value Quoted',
      subtitle: 'All proposals created per period',
      empty: quotedEmpty,
      emptyText: 'No quoted value',
      period: quotedPeriod,
      offset: quotedOffset,
      setPeriod: setQuotedPeriod,
      setOffset: setQuotedOffset,
      render: (big) => (
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={valueQuotedData} margin={margin}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="date" {...xAxisProps} />
            <YAxis {...yAxisProps} tickFormatter={currencyTick} />
            <Tooltip {...tooltipProps} labelFormatter={createMonthlyLabelFormatter(quotedPeriod)} formatter={currencyTooltip} />
            <Legend {...legendProps} />
            <Bar dataKey="totalValueQuoted" fill={SERIES[0]} name="Value quoted" radius={[4, 4, 0, 0]} maxBarSize={32} />
            <Line type="monotone" dataKey="avgProposalValue" stroke={SERIES[1]} strokeWidth={2} dot={big ? { r: 3 } : false} activeDot={{ r: 4 }} name="Avg per proposal" connectNulls />
          </ComposedChart>
        </ResponsiveContainer>
      ),
    },
    revenue: {
      title: 'Revenue & Gross Profit',
      subtitle: 'Running totals over the period',
      empty: revenueEmpty,
      emptyText: 'No won proposals',
      period: revenuePeriod,
      offset: revenueOffset,
      setPeriod: setRevenuePeriod,
      setOffset: setRevenueOffset,
      render: (big) => (
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={revenueData} margin={margin}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="date" {...xAxisProps} />
            <YAxis {...yAxisProps} tickFormatter={currencyTick} />
            <Tooltip {...tooltipProps} labelFormatter={createMonthlyLabelFormatter(revenuePeriod)} formatter={currencyTooltip} />
            <Legend {...legendProps} />
            <Line type="monotone" dataKey="revenue" stroke={SERIES[0]} strokeWidth={2} name="Revenue" dot={big ? { r: 3 } : false} activeDot={{ r: 4 }} />
            <Line type="monotone" dataKey="grossProfit" stroke={SERIES[1]} strokeWidth={2} name="Gross profit" dot={big ? { r: 3 } : false} activeDot={{ r: 4 }} />
          </ComposedChart>
        </ResponsiveContainer>
      ),
    },
    'win-rate': {
      title: 'Win Rate Over Time',
      subtitle: 'Running win rate within the period',
      empty: winRateEmpty,
      emptyText: 'No decided proposals',
      period: winRatePeriod,
      offset: winRateOffset,
      setPeriod: setWinRatePeriod,
      setOffset: setWinRateOffset,
      render: (big) => (
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={winRateData} margin={margin}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="date" {...xAxisProps} />
            <YAxis {...yAxisProps} domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} />
            <Tooltip {...tooltipProps} labelFormatter={createMonthlyLabelFormatter(winRatePeriod)} formatter={percentTooltip} />
            <Legend {...legendProps} />
            <Line type="monotone" dataKey="winRate" stroke={SERIES[0]} strokeWidth={2} name="Win rate" dot={big ? { r: 3 } : false} activeDot={{ r: 4 }} />
            {/* Dashed and neutral: a fitted reference, not a second measure. */}
            <Line type="monotone" dataKey="winRateTrend" stroke={CHART_NEUTRAL} strokeWidth={2} strokeDasharray="6 4" dot={false} activeDot={false} name="Trend" />
          </ComposedChart>
        </ResponsiveContainer>
      ),
    },
  };

  const timeCard = (id: ChartId, enlarged = false) => {
    const c = charts[id];
    return (
      <EnhancedChartCard
        key={id}
        title={c.title}
        subtitle={c.subtitle}
        showTimePeriodToggle
        onTimePeriodChange={(p) => { c.setPeriod(p); if (!enlarged) trackPeriod(id, p); }}
        onPeriodOffsetChange={c.setOffset}
        defaultTimePeriod={c.period}
        defaultPeriodOffset={c.offset}
        onExport={() => handleExport(id)}
        onExpand={enlarged ? () => setEnlargedChart(null) : () => handleEnlarge(id)}
        isEnlarged={enlarged}
        empty={c.empty}
        emptyText={c.emptyText}
      >
        {c.render(enlarged)}
      </EnhancedChartCard>
    );
  };

  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-4 [@container(min-width:64rem)]:grid-cols-4">
        <KPICard
          title="Total Revenue (All Time)"
          value={formatCurrency(mainVersionProposals.filter(q => q.status === 'Won').reduce((sum, q) => sum + (q.total_value || 0), 0))}
          subtitle="All time, won proposals"
        />
        <KPICard
          title="This Month's Revenue"
          value={analytics.totalRevenue.formattedValue}
          trend={{
            value: analytics.totalRevenue.trend,
            direction: analytics.totalRevenue.trendDirection,
            label: 'vs last month',
          }}
        />
        <KPICard
          title="Win Rate"
          value={winRate.current === null ? '—' : `${winRate.current.toFixed(1)}%`}
          info={`Won proposals as a share of those won or rejected this month, compared with last month. All time: ${calculateWinRate(mainVersionProposals).toFixed(1)}%.`}
          trend={winRateChange === null ? undefined : {
            value: winRateChange,
            direction: getTrendDirection(winRateChange),
            unit: ' pts',
            label: 'vs last month',
          }}
          subtitle={winRate.current === null ? 'No decisions yet this month' : winRateChange === null ? 'No decisions last month' : undefined}
        />
        <KPICard
          title="Open Pipeline"
          value={formatCurrency(pipeline.current ?? 0)}
          info="Total value of draft and submitted proposals right now, compared with those open at the end of last month, at today's prices."
          trend={pipelineChange === null ? undefined : {
            value: pipelineChange,
            direction: getTrendDirection(pipelineChange),
            label: 'vs last month',
          }}
          subtitle={pipelineChange === null ? 'Nothing open last month' : undefined}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 [@container(min-width:56rem)]:grid-cols-2">
        {timeCard('value-quoted')}
        {timeCard('revenue')}
        {timeCard('win-rate')}

        <EnhancedChartCard
          title="Proposal Status Breakdown"
          subtitle="Every proposal by where it stands"
          onExport={() => handleExport('status')}
          empty={statusData.length === 0}
          emptyText="No proposals yet"
        >
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={statusData} cx="50%" cy="50%" innerRadius={56} outerRadius={88} dataKey="value" {...sliceStroke}>
                {statusData.map((entry) => (
                  <Cell key={entry.name} fill={STATUS_COLORS[entry.name]} />
                ))}
              </Pie>
              <Tooltip {...tooltipProps} formatter={(value: number, name: string) => [value, name]} />
              <Legend
                {...legendProps}
                formatter={(value: string, entry: any) => {
                  const n = entry.payload?.value ?? 0;
                  const pct = statusTotal > 0 ? Math.round((n / statusTotal) * 100) : 0;
                  return (
                    <span className="tabular-nums" style={{ color: 'var(--content-body-text)' }}>
                      {value} <span style={{ color: 'var(--content-muted-text)' }}>{n} · {pct}%</span>
                    </span>
                  );
                }}
              />
            </PieChart>
          </ResponsiveContainer>
        </EnhancedChartCard>
      </div>

      {enlargedChart && (
        <Dialog open onOpenChange={(open) => !open && setEnlargedChart(null)}>
          <DialogContent className="max-w-[95vw] h-[92vh] p-6 flex flex-col overflow-hidden">
            {timeCard(enlargedChart, true)}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
};
