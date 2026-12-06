// One headline number: label, value, then trend and the definition that qualifies it.
import { Card } from '@/components/ui/card';
import { TrendBadge, type TrendBadgeProps } from './TrendBadge';
import { cn } from '@/lib/utils';

export interface KPICardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  trend?: TrendBadgeProps;
  className?: string;
}

export const KPICard = ({ title, value, subtitle, trend, className }: KPICardProps) => (
  <Card className={cn('flex h-full flex-col gap-2 border-[var(--line)] p-4 shadow-none hover:shadow-none', className)}>
    <h3 className="text-sm font-medium text-[var(--content-muted-text)]">{title}</h3>
    <p className="truncate text-2xl font-semibold tracking-tight tabular-nums text-[var(--content-header-text)]">
      {value}
    </p>
    {(trend || subtitle) && (
      <div className="mt-auto flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {trend && <TrendBadge {...trend} />}
        {subtitle && <span className="text-sm text-[var(--content-muted-text)]">{subtitle}</span>}
      </div>
    )}
  </Card>
);
