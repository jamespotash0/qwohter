// One headline number: label, value, then trend and the definition that qualifies it.
import { Info } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { TrendBadge, type TrendBadgeProps } from './TrendBadge';
import { cn } from '@/lib/utils';

export interface KPICardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  info?: string; // what the number means, behind an (i)
  trend?: TrendBadgeProps;
  className?: string;
}

export const KPICard = ({ title, value, subtitle, info, trend, className }: KPICardProps) => (
  <Card className={cn('flex h-full flex-col gap-2 border-[var(--line)] p-4 shadow-none hover:shadow-none', className)}>
    <div className="flex items-center gap-1">
      <h3 className="text-sm font-medium text-[var(--content-muted-text)]">{title}</h3>
      {info && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" aria-label={`About ${title}`} className="rounded-full text-[var(--content-muted-text)] hover:text-[var(--content-header-text)]">
              <Info className="h-4 w-4" aria-hidden />
            </button>
          </TooltipTrigger>
          <TooltipContent className="max-w-64">{info}</TooltipContent>
        </Tooltip>
      )}
    </div>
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
