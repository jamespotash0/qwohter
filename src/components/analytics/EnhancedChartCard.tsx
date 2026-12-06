// Chart frame for the analytics tabs: title, one period control, an actions menu, and an honest empty state.
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Download, Maximize2, MoreHorizontal, ChevronLeft, ChevronRight } from 'lucide-react';
import { ReactNode, useState } from 'react';
import { cn } from '@/lib/utils';
import { format, subMonths, subWeeks, subYears, startOfWeek } from 'date-fns';

export type TimePeriod = 'weekly' | 'monthly' | 'yearly';

export interface EnhancedChartCardProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  showTimePeriodToggle?: boolean;
  onExport?: () => void;
  onExpand?: () => void;
  onTimePeriodChange?: (period: TimePeriod) => void;
  onPeriodOffsetChange?: (offset: number) => void;
  defaultTimePeriod?: TimePeriod;
  defaultPeriodOffset?: number;
  className?: string;
  isEnlarged?: boolean;
  /** Nothing to plot: show emptyText (plus the period, when the card has one) instead of a blank grid. */
  empty?: boolean;
  emptyText?: string;
}

const periodLabel = (period: TimePeriod, offset: number) => {
  const now = new Date();
  if (period === 'weekly') return format(startOfWeek(subWeeks(now, offset)), "MMM d ''yy");
  if (period === 'yearly') return format(subYears(now, offset), 'yyyy');
  return format(subMonths(now, offset), "MMM ''yy");
};

export const EnhancedChartCard = ({
  title,
  subtitle,
  children,
  showTimePeriodToggle = false,
  onExport,
  onExpand,
  onTimePeriodChange,
  onPeriodOffsetChange,
  defaultTimePeriod = 'monthly',
  defaultPeriodOffset = 0,
  className,
  isEnlarged = false,
  empty = false,
  emptyText = 'No proposals',
}: EnhancedChartCardProps) => {
  const [timePeriod, setTimePeriod] = useState<TimePeriod>(defaultTimePeriod);
  const [periodOffset, setPeriodOffset] = useState(defaultPeriodOffset);
  const label = showTimePeriodToggle ? periodLabel(timePeriod, periodOffset) : null;

  const changePeriod = (period: TimePeriod) => {
    setTimePeriod(period);
    setPeriodOffset(0);
    onTimePeriodChange?.(period);
    onPeriodOffsetChange?.(0);
  };

  const step = (delta: 1 | -1) => {
    const next = periodOffset + delta;
    if (next < 0) return; // no future periods
    setPeriodOffset(next);
    onPeriodOffsetChange?.(next);
  };

  const hasMenu = Boolean(onExport || onExpand);

  return (
    <Card
      className={cn(
        // Size queries key off the card, so the header holds whether the page is full width or beside a docked panel.
        '[container-type:inline-size]',
        // Enlarged, the dialog is the frame: a second border inside it collided with the close button.
        isEnlarged
          ? 'flex h-full flex-col !border-0 !bg-transparent !shadow-none hover:!shadow-none !rounded-none'
          : 'border-[var(--line)] shadow-none hover:shadow-none',
        className
      )}
    >
      <div
        className={cn(
          'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-3 p-4',
          '[@container(min-width:34rem)]:grid-cols-[minmax(0,1fr)_auto_auto]',
          isEnlarged && 'px-0 pt-0 pr-10'
        )}
      >
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-[var(--content-header-text)]">{title}</h3>
          {subtitle && <p className="mt-0.5 text-sm text-[var(--content-muted-text)]">{subtitle}</p>}
        </div>

        {showTimePeriodToggle && (
          <div
            className={cn(
              'col-span-2 row-start-2 flex h-8 w-fit items-center rounded-md border border-[var(--line)] text-sm',
              '[@container(min-width:34rem)]:col-span-1 [@container(min-width:34rem)]:col-start-2 [@container(min-width:34rem)]:row-start-1'
            )}
          >
            <Button variant="ghost" size="icon" className="h-full w-8 rounded-r-none" onClick={() => step(1)} aria-label="Previous period">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="min-w-[4.5rem] text-center font-medium tabular-nums text-[var(--content-header-text)]">{label}</span>
            <Button
              variant="ghost"
              size="icon"
              className="h-full w-8 rounded-none disabled:opacity-30"
              onClick={() => step(-1)}
              disabled={periodOffset === 0}
              aria-label="Next period"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Select value={timePeriod} onValueChange={(v) => changePeriod(v as TimePeriod)}>
              <SelectTrigger
                aria-label="Group by"
                className="h-full w-auto gap-1 rounded-l-none border-0 border-l border-[var(--line)] bg-transparent px-2 text-sm shadow-none focus:ring-0 dark:bg-transparent"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="monthly">Month</SelectItem>
                <SelectItem value="yearly">Year</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}

        {hasMenu && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`${title} actions`}
                className="col-start-2 row-start-1 h-8 w-8 text-[var(--content-muted-text)] [@container(min-width:34rem)]:col-start-3"
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              {onExpand && !isEnlarged && (
                <DropdownMenuItem onClick={onExpand}>
                  <Maximize2 className="mr-2 h-3.5 w-3.5" />
                  Enlarge
                </DropdownMenuItem>
              )}
              {onExport && (
                <DropdownMenuItem onClick={onExport}>
                  <Download className="mr-2 h-3.5 w-3.5" />
                  Export data
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <CardContent className={cn('px-4 pb-4', isEnlarged ? 'min-h-0 flex-1 px-0 pb-0' : 'h-80')}>
        {empty ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
            <p className="text-sm font-medium text-[var(--content-body-text)]">
              {emptyText}
              {label && ` in ${label}`}
              {label && periodOffset === 0 && ' yet'}
            </p>
            {label && (
              <p className="text-sm text-[var(--content-muted-text)]">
                {timePeriod === 'yearly' ? 'Step back a year.' : 'Step back a month, or group by year.'}
              </p>
            )}
          </div>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  );
};
