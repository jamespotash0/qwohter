// Pipeline tab: how fast proposals move, how long wins take, and what has gone quiet.
import { useMemo } from 'react';
import type { Proposal } from '@/services/proposalsService';
import { KPICard } from '@/components/analytics';
import { EnhancedChartCard } from '@/components/analytics/EnhancedChartCard';
import { calculateVelocityMetrics, calculateTimeToWinDistribution } from '@/utils/analytics/velocityCalculations';
import { formatCurrency } from '@/utils/analytics/coreCalculations';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { SERIES, CHART_TOOLTIP_STYLE, TOOLTIP_LABEL_STYLE, gridProps, xAxisProps, yAxisProps, tooltipProps } from './analyticsConstants';
import { DataTable } from './DataTable';

interface AnalyticsPipelineTabProps {
  proposals: Proposal[];
}

const HistogramTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  const data = payload[0].payload;
  return (
    <div style={CHART_TOOLTIP_STYLE}>
      <p style={TOOLTIP_LABEL_STYLE}>{label}</p>
      <p>Proposals won: {data.count}</p>
      <p>Avg deal value: {formatCurrency(data.avgValue)}</p>
    </div>
  );
};

export const AnalyticsPipelineTab = ({ proposals }: AnalyticsPipelineTabProps) => {
  const velocity = useMemo(() => calculateVelocityMetrics(proposals), [proposals]);
  const distribution = useMemo(() => calculateTimeToWinDistribution(proposals), [proposals]);
  const stale = velocity.staleProposals;

  const formatDays = (value: number | null) => (value !== null ? `${value.toFixed(0)} days` : '—');

  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-4 [@container(min-width:64rem)]:grid-cols-4">
        <KPICard title="Avg Days to Win" value={formatDays(velocity.avgDaysToWin)} subtitle="Submitted to won" />
        <KPICard title="Avg Days to Decision" value={formatDays(velocity.avgDaysToDecision)} subtitle="Submitted to won or rejected" />
        <KPICard title="Avg Days in Draft" value={formatDays(velocity.avgDaysInDraft)} subtitle="Created to submitted" />
        <KPICard title="Stale Proposals" value={velocity.staleCount.toString()} subtitle="Waiting 30+ days" />
      </div>

      <div className="grid grid-cols-1 gap-4 [@container(min-width:56rem)]:grid-cols-2">
        <EnhancedChartCard
          title="Time-to-Win Distribution"
          subtitle="How long won proposals take to close"
          empty={distribution.every((d) => !d.count)}
          emptyText="No won proposals yet"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={distribution} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="bucket" {...xAxisProps} />
              <YAxis {...yAxisProps} allowDecimals={false} />
              <Tooltip {...tooltipProps} content={<HistogramTooltip />} />
              <Bar dataKey="count" name="Proposals won" fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={48} />
            </BarChart>
          </ResponsiveContainer>
        </EnhancedChartCard>

        <EnhancedChartCard
          title="Stale Proposals"
          subtitle="Submitted proposals waiting 30+ days"
          empty={stale.length === 0}
          emptyText="Nothing stale: every submitted proposal has moved within 30 days"
        >
          <DataTable
            columns={[
              { label: 'Project', truncate: true },
              { label: 'Client', truncate: true },
              { label: 'Value', numeric: true },
              { label: 'Days waiting', numeric: true },
            ]}
            rows={stale.map((row) => ({
              key: row.id,
              cells: [row.projectName, row.clientName, formatCurrency(row.totalValue), row.daysSinceSubmission],
            }))}
          />
        </EnhancedChartCard>
      </div>
    </>
  );
};
