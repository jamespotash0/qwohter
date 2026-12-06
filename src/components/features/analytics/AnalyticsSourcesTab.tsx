// Sources tab: where proposals come from and how the work is classified.
import { useState, useMemo, type ReactNode } from 'react';
import type { Proposal } from '@/services/proposalsService';
import { EnhancedChartCard } from '@/components/analytics/EnhancedChartCard';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { SERIES, gridProps, xAxisProps, yAxisProps, tooltipProps, legendProps, sliceStroke, foldToSlots } from './analyticsConstants';
import { formatCurrency, generateAnalyticsSummary } from '@/utils/analyticsCalculations';
import { trackEvent } from '@/lib/analytics';
import { DataTable } from './DataTable';
import { cn } from '@/lib/utils';

export interface AnalyticsSourcesTabProps {
  proposals: Proposal[];
}

type ChartId = 'sources' | 'category-of-work' | 'project-type' | 'location-type' | 'work-classification';

// Conversion reads as a status: good (won tint), middling (neutral), poor (lost tint).
const conversionTone = (rate: number) =>
  rate >= 50
    ? 'bg-[var(--status-won-bg)] text-[var(--status-won-text)]'
    : rate >= 25
    ? 'bg-[var(--status-draft-bg)] text-[var(--status-draft-text)]'
    : 'bg-[var(--status-lost-bg)] text-[var(--status-lost-text)]';

const classificationLabel = (union: boolean, prevailing: boolean) =>
  union && prevailing ? 'Union + Prevailing Wage' : union ? 'Union' : prevailing ? 'Prevailing Wage' : 'Standard';

const countTooltip = (value: number, name: string) => [value, name === 'Proposals' ? 'Total proposals' : name];

export const AnalyticsSourcesTab = ({ proposals }: AnalyticsSourcesTabProps) => {
  const [enlargedChart, setEnlargedChart] = useState<ChartId | null>(null);
  const analytics = useMemo(() => generateAnalyticsSummary(proposals, 'monthly'), [proposals]);

  const locations = useMemo(
    () => foldToSlots(analytics.locationTypeMetrics.filter((l) => l.proposalCount > 0), 'proposalCount', 'locationType'),
    [analytics.locationTypeMetrics]
  );
  const locationTotal = locations.reduce((sum, l) => sum + l.proposalCount, 0);

  const handleExport = (chartName: string) => {
    console.log(`Exporting ${chartName} data...`);
  };

  const handleEnlarge = (chartName: ChartId) => {
    trackEvent('analytics_chart_enlarged', { chart: chartName, tab: 'sources' });
    setEnlargedChart(chartName);
  };

  // Proposals vs won, side by side: two series, so slots 1 and 2 and a legend.
  const wonBars = (data: any[], labelKey: string) => (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }} barGap={2}>
        <CartesianGrid {...gridProps} />
        {/* Angle labels only when there are too many to sit flat. */}
        <XAxis dataKey={labelKey} {...xAxisProps} interval={0} {...(data.length > 4 ? { angle: -30, textAnchor: 'end', height: 64 } : {})} />
        <YAxis {...yAxisProps} allowDecimals={false} />
        <Tooltip {...tooltipProps} formatter={countTooltip} />
        <Legend {...legendProps} verticalAlign="top" align="right" wrapperStyle={{ ...legendProps.wrapperStyle, paddingTop: 0, paddingBottom: 8 }} />
        <Bar dataKey="proposalCount" fill={SERIES[0]} name="Proposals" radius={[4, 4, 0, 0]} maxBarSize={28} />
        <Bar dataKey="wonCount" fill={SERIES[1]} name="Won" radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  );

  const charts: Record<ChartId, { title: string; subtitle: string; empty: boolean; emptyText: string; render: (big: boolean) => ReactNode }> = {
    sources: {
      title: 'Proposal Source Performance',
      subtitle: 'Revenue and conversion by source',
      empty: analytics.sourceMetrics.length === 0,
      emptyText: 'No proposal sources recorded yet',
      render: (big) => (
        <DataTable
          large={big}
          columns={[{ label: 'Source' }, { label: 'Proposals', numeric: true }, { label: 'Avg value', numeric: true }, { label: 'Conv. rate', numeric: true }]}
          rows={analytics.sourceMetrics.map((s, i) => ({
            key: i,
            cells: [
              s.source,
              s.proposalCount,
              formatCurrency(s.averageValue),
              <span className={cn('inline-flex rounded-sm px-2 py-0.5 text-sm font-medium', conversionTone(s.conversionRate))}>
                {s.conversionRate.toFixed(1)}%
              </span>,
            ],
          }))}
        />
      ),
    },
    'category-of-work': {
      title: 'Category of Work',
      subtitle: 'Proposals by work category',
      empty: analytics.categoryOfWorkMetrics.length === 0,
      emptyText: 'No work categories recorded yet',
      render: () => wonBars(analytics.categoryOfWorkMetrics, 'category'),
    },
    'project-type': {
      title: 'Project Type',
      subtitle: 'Proposals by project type',
      empty: analytics.projectTypeMetrics.length === 0,
      emptyText: 'No project types recorded yet',
      render: () => wonBars(analytics.projectTypeMetrics, 'projectType'),
    },
    'location-type': {
      title: 'Location Type',
      subtitle: 'Proposals by location type',
      empty: locations.length === 0,
      emptyText: 'No location types recorded yet',
      render: () => (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={locations} cx="50%" cy="50%" innerRadius={56} outerRadius={88} dataKey="proposalCount" nameKey="locationType" {...sliceStroke}>
              {locations.map((l, i) => (
                <Cell key={String(l.locationType)} fill={SERIES[i]} />
              ))}
            </Pie>
            <Tooltip {...tooltipProps} formatter={(value: number, name: string) => [value, name]} />
            <Legend
              {...legendProps}
              formatter={(value: string, entry: any) => {
                const n = entry.payload?.proposalCount ?? 0;
                const pct = locationTotal > 0 ? Math.round((n / locationTotal) * 100) : 0;
                return (
                  <span className="tabular-nums" style={{ color: 'var(--content-body-text)' }}>
                    {value} <span style={{ color: 'var(--content-muted-text)' }}>{n} · {pct}%</span>
                  </span>
                );
              }}
            />
          </PieChart>
        </ResponsiveContainer>
      ),
    },
    'work-classification': {
      title: 'Work Classification',
      subtitle: 'Union and prevailing wage breakdown',
      empty: analytics.workClassificationMetrics.length === 0,
      emptyText: 'No work classifications recorded yet',
      render: (big) => (
        <DataTable
          large={big}
          columns={[{ label: 'Classification' }, { label: 'Proposals', numeric: true }, { label: 'Won', numeric: true }, { label: 'Revenue', numeric: true }]}
          rows={analytics.workClassificationMetrics.map((item, i) => ({
            key: i,
            cells: [
              classificationLabel(item.isUnion, item.isPrevailingWage),
              item.proposalCount,
              item.wonCount,
              formatCurrency(item.revenue),
            ],
          }))}
        />
      ),
    },
  };

  const card = (id: ChartId, enlarged = false) => {
    const c = charts[id];
    return (
      <EnhancedChartCard
        key={id}
        title={c.title}
        subtitle={c.subtitle}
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
      <div className="grid grid-cols-1 gap-4 [@container(min-width:56rem)]:grid-cols-2">
        {(Object.keys(charts) as ChartId[]).map((id) => card(id))}
      </div>

      {enlargedChart && (
        <Dialog open onOpenChange={(open) => !open && setEnlargedChart(null)}>
          <DialogContent className="max-w-[95vw] h-[92vh] p-6 flex flex-col overflow-hidden">
            {card(enlargedChart, true)}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
};
