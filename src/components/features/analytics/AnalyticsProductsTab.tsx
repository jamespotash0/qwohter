// Products tab: proposals by product type and by model. Each is one series, so one hue and no legend.
import { useState, useMemo } from 'react';
import type { Proposal } from '@/services/proposalsService';
import { EnhancedChartCard } from '@/components/analytics/EnhancedChartCard';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { SERIES, gridProps, xAxisProps, yAxisProps, tooltipProps } from './analyticsConstants';
import { generateAnalyticsSummary } from '@/utils/analyticsCalculations';
import { trackEvent } from '@/lib/analytics';

export interface AnalyticsProductsTabProps {
  proposals: Proposal[];
}

type ChartId = 'products' | 'product-models';

const countTooltip = (value: number) => [value, 'Proposals'];

export const AnalyticsProductsTab = ({ proposals }: AnalyticsProductsTabProps) => {
  const [enlargedChart, setEnlargedChart] = useState<ChartId | null>(null);
  const analytics = useMemo(() => generateAnalyticsSummary(proposals, 'monthly'), [proposals]);

  const handleExport = (chartName: string) => {
    console.log(`Exporting ${chartName} data...`);
  };

  const handleEnlarge = (chartName: ChartId) => {
    trackEvent('analytics_chart_enlarged', { chart: chartName, tab: 'products' });
    setEnlargedChart(chartName);
  };

  // Horizontal bars: product and model names stay readable instead of angled under the axis.
  const charts: Record<ChartId, { title: string; subtitle: string; emptyText: string; data: any[]; labelKey: string; labelWidth: number; withDomain?: boolean }> = {
    products: {
      title: 'Most Proposed Products',
      subtitle: 'Proposals by product type',
      emptyText: 'No products on proposals yet',
      data: analytics.productMetrics,
      labelKey: 'productDomain',
      labelWidth: 140,
    },
    'product-models': {
      title: 'Product Breakdown by Model',
      subtitle: 'Proposals by model, across all product types',
      emptyText: 'No models on proposals yet',
      data: analytics.productModelMetrics,
      labelKey: 'model',
      labelWidth: 140,
      withDomain: true,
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
        empty={c.data.length === 0}
        emptyText={c.emptyText}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={c.data} layout="vertical" margin={{ left: 0, right: 16, top: 0, bottom: 0 }}>
            <CartesianGrid {...gridProps} vertical horizontal={false} />
            <XAxis type="number" {...xAxisProps} allowDecimals={false} />
            <YAxis type="category" dataKey={c.labelKey} {...yAxisProps} width={c.labelWidth} interval={0} />
            <Tooltip
              {...tooltipProps}
              formatter={countTooltip}
              labelFormatter={(label, payload) =>
                c.withDomain && payload?.[0] ? `${payload[0].payload.productDomain} · ${label}` : label
              }
            />
            <Bar dataKey="proposalCount" name="Proposals" fill={SERIES[0]} radius={[0, 4, 4, 0]} maxBarSize={20} />
          </BarChart>
        </ResponsiveContainer>
      </EnhancedChartCard>
    );
  };

  return (
    <>
      <div className="grid grid-cols-1 gap-4 [@container(min-width:56rem)]:grid-cols-2">
        {card('products')}
        {card('product-models')}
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
