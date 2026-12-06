// The Analytics panel's two small charts. Plain HTML bars: the panel loads on every page, Recharts shouldn't.
import { useMemo, type ReactNode } from 'react';
import { format } from 'date-fns';
import { Portal as TooltipPortal } from '@radix-ui/react-tooltip';
import type { Proposal } from '@/services/proposalsService';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { SERIES, STATUS_COLORS } from '@/components/features/analytics/analyticsConstants';
import { calculateQuotedByMonth, calculateStatusBreakdown, formatCurrency } from '@/utils/analyticsCalculations';

const compact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 });
const countLabel = (n: number) => `${n} proposal${n === 1 ? '' : 's'}`;

function Section({ title, empty, children }: { title: string; empty?: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-sm font-medium leading-5 text-[var(--content-header-text)]">{title}</h3>
      {empty
        ? <p className="flex h-12 items-center justify-center text-sm text-[var(--content-muted-text)]">{empty}</p>
        : <TooltipProvider delayDuration={100}>{children}</TooltipProvider>}
    </section>
  );
}

/** Tooltip on hover or focus; the whole row or column is the target, not just the painted bar. */
function Mark({ value, label, className, children }: { value: string; label: string; className: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div role="img" tabIndex={0} aria-label={`${label}: ${value}`} className={`group rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}>
          {children}
        </div>
      </TooltipTrigger>
      {/* Portaled and raised: the card clips its children and floats above z-50. */}
      <TooltipPortal>
        <TooltipContent className="z-[60]">
          <span className="font-semibold tabular-nums">{value}</span>
          <span className="ml-2 text-muted-foreground">{label}</span>
        </TooltipContent>
      </TooltipPortal>
    </Tooltip>
  );
}

export function QuotedByMonth({ proposals }: { proposals: Proposal[] }) {
  const months = useMemo(() => calculateQuotedByMonth(proposals), [proposals]);
  const max = Math.max(...months.map((m) => m.value));
  return (
    <Section title="Quoted, last 6 months" empty={max > 0 ? undefined : 'Nothing quoted in the last 6 months'}>
      <div className="grid h-24 grid-cols-6">
        {months.map(({ month, value, count }) => (
          <Mark
            key={month.getTime()}
            value={formatCurrency(value)}
            label={`${format(month, 'MMMM yyyy')}, ${countLabel(count)}`}
            className="flex min-w-0 flex-col text-center text-xs tabular-nums text-[var(--content-muted-text)]"
          >
            <div className="flex min-h-0 flex-1 flex-col items-center justify-end border-b border-[var(--line)]">
              {value > 0 && (
                <>
                  <span className="text-[var(--content-body-text)]">{compact.format(value)}</span>
                  {/* 56px is the plot less its value label; 2px keeps a tiny month visible. */}
                  <div className="mt-1 w-6 shrink-0 rounded-t group-hover:opacity-80" style={{ height: Math.max(2, (value / max) * 56), background: SERIES[0] }} />
                </>
              )}
            </div>
            <span className="pt-1">{format(month, 'MMM')}</span>
          </Mark>
        ))}
      </div>
    </Section>
  );
}

export function StatusBars({ proposals }: { proposals: Proposal[] }) {
  const { draft, submitted, won, rejected } = calculateStatusBreakdown(proposals);
  const rows: [string, number][] = [['Draft', draft], ['Submitted', submitted], ['Won', won], ['Rejected', rejected]];
  const total = draft + submitted + won + rejected;
  const max = Math.max(...rows.map(([, n]) => n));
  return (
    <Section title="Where proposals stand" empty={total > 0 ? undefined : 'No proposals yet'}>
      <div>
        {rows.map(([status, n]) => (
          <Mark key={status} value={countLabel(n)} label={`${status}, ${Math.round((n / total) * 100)}%`} className="flex h-5 items-center gap-2 text-sm">
            <span className="w-20 shrink-0 text-[var(--content-muted-text)]">{status}</span>
            <div className="min-w-0 flex-1">
              {n > 0 && <div className="h-3 min-w-[2px] rounded-r group-hover:opacity-80" style={{ width: `${(n / max) * 100}%`, background: STATUS_COLORS[status] }} />}
            </div>
            <span className="w-8 shrink-0 text-right tabular-nums text-[var(--content-body-text)]">{n}</span>
          </Mark>
        ))}
      </div>
    </Section>
  );
}
