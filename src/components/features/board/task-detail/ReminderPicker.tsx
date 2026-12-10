// "Remind me": pick a day (shortcuts relative to the due date, or any date), a time and a repeat.
// The reminder arrives in the bell and by email, for the current user only.
import { useState } from 'react';
import { differenceInCalendarDays, format, isToday, isTomorrow, isValid, parseISO, subDays } from 'date-fns';
import { BellRinging, BellSimple, CheckCircle, Warning } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn, parseLocalDate } from '@/lib/utils';
import type { ScheduledNotificationRecurrence as Recurrence } from '@/lib/types/scheduledNotifications';

interface ReminderPickerProps {
  dueDate: string | null;
  reminderDate: string | null;
  reminderRecurrence: Recurrence;
  reminderSent?: boolean;
  lastReminderSentAt?: string | null;
  onReminderChange: (reminderDate: string | null, recurrence: Recurrence) => void;
  disabled?: boolean;
}

const SHORTCUTS = [
  { label: 'Day of', days: 0 },
  { label: '1 day before', days: 1 },
  { label: '2 days before', days: 2 },
  { label: '1 week before', days: 7 },
];

const REPEAT_LABEL: Record<Recurrence, string> = { Once: "Don't repeat", Daily: 'Daily until due', Weekly: 'Weekly until due' };

/** Repeats only make sense while there are days left before the due date. */
export function repeatOptions(day: string, dueDate: string | null): Recurrence[] {
  if (!dueDate || !day) return ['Once', 'Daily', 'Weekly'];
  const left = differenceInCalendarDays(parseLocalDate(dueDate), parseLocalDate(day));
  if (left <= 0) return ['Once'];
  return left < 7 ? ['Once', 'Daily'] : ['Once', 'Daily', 'Weekly'];
}

const at = (day: string, time: string) => {
  const d = parseLocalDate(day);
  const [h, m] = time.split(':').map(Number);
  d.setHours(h ?? 9, m ?? 0, 0, 0);
  return d;
};

const dayName = (d: Date) => (isToday(d) ? 'today' : isTomorrow(d) ? 'tomorrow' : format(d, 'MMM d'));

export function ReminderPicker({
  dueDate, reminderDate, reminderRecurrence, reminderSent = false, lastReminderSentAt, onReminderChange, disabled = false,
}: ReminderPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [day, setDay] = useState('');
  const [time, setTime] = useState('09:00');
  const [repeat, setRepeat] = useState<Recurrence>('Once');

  const saved = reminderDate && isValid(parseISO(reminderDate)) ? parseISO(reminderDate) : null;
  const lastSent = lastReminderSentAt && isValid(parseISO(lastReminderSentAt)) ? parseISO(lastReminderSentAt) : null;
  const status: 'sent' | 'expired' | 'scheduled' | null = !saved
    ? null
    : (reminderRecurrence === 'Once' && reminderSent) || (reminderRecurrence !== 'Once' && lastSent && isToday(lastSent))
      ? 'sent'
      : reminderRecurrence === 'Once' && saved < new Date()
        ? 'expired'
        : 'scheduled';

  const label = !saved
    ? 'No reminder'
    : status === 'sent'
      ? lastSent ? `Sent ${format(lastSent, 'MMM d, h:mm a')}` : 'Sent'
      : status === 'expired'
        ? 'Expired'
        : `${reminderRecurrence === 'Once' ? '' : `${reminderRecurrence} from `}${format(saved, 'MMM d, h:mm a')}`;

  const today = format(new Date(), 'yyyy-MM-dd');
  const shortcuts = dueDate
    ? SHORTCUTS.map((s) => ({ ...s, day: format(subDays(parseLocalDate(dueDate), s.days), 'yyyy-MM-dd') })).filter((s) => s.day >= today)
    : [];
  const options = repeatOptions(day, dueDate);
  const when = day ? at(day, time) : null;
  const inPast = !!when && when <= new Date();

  const open = (next: boolean) => {
    setIsOpen(next);
    if (!next) return;
    // Start from the saved reminder, else the first shortcut that's still ahead, else blank.
    if (saved && status === 'scheduled') {
      setDay(format(saved, 'yyyy-MM-dd'));
      setTime(format(saved, 'HH:mm'));
      setRepeat(reminderRecurrence);
    } else {
      setDay(shortcuts.find((s) => s.days === 1)?.day ?? shortcuts[0]?.day ?? '');
      setTime('09:00');
      setRepeat('Once');
    }
  };

  const pickDay = (next: string) => {
    setDay(next);
    if (!repeatOptions(next, dueDate).includes(repeat)) setRepeat('Once');
  };

  return (
    <Popover open={isOpen} onOpenChange={open}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            'h-8 px-2 text-sm rounded-[var(--radius-menu-item)] flex items-center gap-1.5 bg-[var(--accent-cream)] hover:bg-[var(--line)] transition-colors',
            status === 'scheduled' && 'bg-[var(--status-pending-bg)] text-[var(--status-pending-text)]',
            status === 'sent' && 'bg-[var(--status-won-bg)] text-[var(--status-won-text)]',
            (status === 'expired' || !saved) && 'text-[var(--content-muted-text)]',
            disabled && 'opacity-50 cursor-not-allowed'
          )}
        >
          {status === 'sent' ? <CheckCircle className="w-4 h-4" weight="fill" />
            : status === 'expired' ? <Warning className="w-4 h-4" weight="fill" />
            : status === 'scheduled' ? <BellRinging className="w-4 h-4" weight="fill" />
            : <BellSimple className="w-4 h-4" />}
          {label}
        </button>
      </PopoverTrigger>

      <PopoverContent className="w-80 p-3 space-y-3" align="start">
        <p className="text-xs text-[var(--content-muted-text)]">
          Only you get this reminder, in your notifications and by email.
          {status === 'expired' && ' The last one was set for a time that has passed.'}
        </p>

        <div className="space-y-1.5">
          <span className="text-sm font-medium text-[var(--content-header-text)]">Day</span>
          {shortcuts.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {shortcuts.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => pickDay(s.day)}
                  className={cn(
                    'h-7 px-2 text-xs rounded-[var(--radius-menu-item)] border border-[var(--line)] hover:bg-[var(--accent-cream)]',
                    day === s.day && 'border-[var(--brand-coral)] bg-[var(--accent-cream)] text-[var(--brand-coral-ink)] font-medium'
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}
          <Input
            type="date"
            aria-label="Reminder day"
            value={day}
            min={today}
            max={dueDate || undefined}
            onChange={(e) => pickDay(e.target.value)}
            className="h-8 text-sm"
          />
        </div>

        <div className="flex gap-2">
          <label className="flex-1 space-y-1.5">
            <span className="text-sm font-medium text-[var(--content-header-text)]">Time</span>
            <Input type="time" value={time} onChange={(e) => setTime(e.target.value || '09:00')} className="h-8 text-sm" />
          </label>
          {options.length > 1 && (
            <div className="flex-1 space-y-1.5">
              <span className="text-sm font-medium text-[var(--content-header-text)]">Repeat</span>
              <Select value={repeat} onValueChange={(v) => setRepeat(v as Recurrence)}>
                <SelectTrigger aria-label="Repeat" className="h-8 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent className="z-[200]">
                  {options.map((o) => <SelectItem key={o} value={o}>{REPEAT_LABEL[o]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {when && (
          <p className={cn('text-sm', inPast ? 'text-[var(--status-lost-text)]' : 'text-[var(--content-body-text)]')}>
            {inPast
              ? 'That time has passed. Pick a later one.'
              : `Reminds you ${dayName(when)} at ${format(when, 'h:mm a')}${repeat === 'Once' ? '' : `, then ${repeat.toLowerCase()} until due`}.`}
          </p>
        )}

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            className="h-8 flex-1"
            disabled={!when || inPast}
            onClick={() => {
              if (!when) return;
              onReminderChange(when.toISOString(), options.includes(repeat) ? repeat : 'Once');
              setIsOpen(false);
            }}
          >
            Set reminder
          </Button>
          {saved && (
            <Button
              size="sm"
              variant="ghost"
              className="h-8 text-[var(--status-lost-text)]"
              onClick={() => { onReminderChange(null, 'Once'); setIsOpen(false); }}
            >
              Remove
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
