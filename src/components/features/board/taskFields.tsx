// Priority and due-date display and pickers, shared by the board card, quick add and the task panel.
import { useState, type ReactNode } from 'react';
import { differenceInCalendarDays, format, parse } from 'date-fns';
import { Flag } from '@phosphor-icons/react';
import { Calendar as CalendarPicker } from '@/components/ui/calendar';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Hint } from '@/components/ui/tooltip';
import { cn, parseLocalDate } from '@/lib/utils';
import type { TaskPriority } from '@/lib/types/projectTasks';

export const PRIORITIES: TaskPriority[] = ['High', 'Medium', 'Low'];

export const PRIORITY_COLOR: Record<TaskPriority, string> = {
  High: 'text-[var(--status-lost-text)]',
  Medium: 'text-[var(--chart-3)]',
  Low: 'text-[var(--content-muted-text)]',
};

// Only late and imminent dates get colour; a date next month is just a date.
export function dueInfo(due: string, today = new Date()): { label: string; className: string } {
  const days = differenceInCalendarDays(parseLocalDate(due), today);
  if (days < 0) {
    const late = -days;
    return { label: `${late} ${late === 1 ? 'day' : 'days'} overdue`, className: 'bg-[var(--status-lost-bg)] text-[var(--status-lost-text)]' };
  }
  if (days === 0) return { label: 'Today', className: 'bg-[var(--status-pending-bg)] text-[var(--status-pending-text)]' };
  if (days === 1) return { label: 'Tomorrow', className: 'bg-[var(--status-pending-bg)] text-[var(--status-pending-text)]' };
  return { label: format(parseLocalDate(due), 'MMM d, yyyy'), className: 'text-[var(--content-body-text)]' };
}

const menuItem = 'w-full text-left px-2 py-1.5 text-sm rounded-[var(--radius-menu-item)] hover:bg-gray-100 flex items-center gap-2';

export function PriorityPicker({ value, onChange, className, showLabel }: {
  value: TaskPriority | null;
  onChange: (p: TaskPriority | null) => void;
  className?: string;
  showLabel?: boolean;
}) {
  const label = value ?? 'No priority';
  return (
    <Popover>
      <Hint label={`Priority: ${label}`}>
        <PopoverTrigger asChild onClick={(e) => e.stopPropagation()}>
          <button type="button" aria-label={`Priority: ${label}`} className={cn('flex items-center gap-1.5', className)}>
            <Flag weight={value ? 'fill' : 'regular'} className={cn('w-4 h-4', value ? PRIORITY_COLOR[value] : 'text-[var(--content-muted-text)]')} />
            {showLabel && <span className={cn(!value && 'text-[var(--content-muted-text)]')}>{label}</span>}
          </button>
        </PopoverTrigger>
      </Hint>
      <PopoverContent className="w-40 p-1" align="start" onClick={(e) => e.stopPropagation()}>
        {PRIORITIES.map((p) => (
          <PopoverClose asChild key={p}>
            <button type="button" onClick={() => onChange(p)} className={cn(menuItem, value === p && 'bg-gray-100')}>
              <Flag weight="fill" className={cn('w-4 h-4', PRIORITY_COLOR[p])} />
              {p}
            </button>
          </PopoverClose>
        ))}
        <PopoverClose asChild>
          <button type="button" onClick={() => onChange(null)} className={cn(menuItem, 'text-[var(--content-muted-text)]', !value && 'bg-gray-100')}>
            <Flag className="w-4 h-4" />
            No priority
          </button>
        </PopoverClose>
      </PopoverContent>
    </Popover>
  );
}

/** value and onChange use the column's plain date, yyyy-MM-dd. */
export function DueDatePicker({ value, onChange, empty, className, align = 'start' }: {
  value: string | null;
  onChange: (date: string | null) => void;
  empty: ReactNode;
  className?: string;
  align?: 'start' | 'end';
}) {
  const info = value ? dueInfo(value) : null;
  // The card shows "Tomorrow" or "Dec 12"; the hover gives the full date.
  const hover = value ? `Due ${format(parse(value, 'yyyy-MM-dd', new Date()), 'EEE, MMM d, yyyy')}` : 'Set due date';
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Hint label={hover}>
        <PopoverTrigger asChild onClick={(e) => e.stopPropagation()}>
          <button type="button" aria-label={hover} className={cn('flex items-center gap-1.5', info?.className, className)}>
            {info ? info.label : empty}
          </button>
        </PopoverTrigger>
      </Hint>
      <PopoverContent className="w-auto p-0" align={align} onClick={(e) => e.stopPropagation()}>
        <CalendarPicker
          mode="single"
          selected={value ? parseLocalDate(value) : undefined}
          defaultMonth={value ? parseLocalDate(value) : new Date()}
          disabled={{ before: new Date() }}
          onSelect={(date) => { if (date) onChange(format(date, 'yyyy-MM-dd')); setOpen(false); }}
          initialFocus
        />
        {value && (
          <div className="border-t border-[var(--line)] p-1">
            <button type="button" className={cn(menuItem, 'justify-center text-[var(--content-muted-text)]')} onClick={() => { onChange(null); setOpen(false); }}>
              Remove date
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
