/** Presentation helpers shared by the notification bell and the notifications panel. */

import {
  At, Bell, CalendarCheck, ChatCircle, CheckCircle, ClipboardText, CreditCard, Eye, PenNib,
  Trophy, UserPlus, WarningCircle, XCircle, type Icon,
} from '@phosphor-icons/react';
import type { Notification } from '@/lib/types/notifications';

// Good news in green, problems in red, everything else neutral; coral stays for "unread".
const ICONS: Partial<Record<Notification['type'], { Icon: Icon; tone: string }>> = {
  task_assigned: { Icon: ClipboardText, tone: 'neutral' },
  task_due: { Icon: CalendarCheck, tone: 'neutral' },
  task_reminder: { Icon: CalendarCheck, tone: 'neutral' },
  reminder: { Icon: CalendarCheck, tone: 'neutral' },
  reminder_due: { Icon: CalendarCheck, tone: 'neutral' },
  update_mention: { Icon: At, tone: 'neutral' },
  update_reply: { Icon: ChatCircle, tone: 'neutral' },
  signature_sent: { Icon: PenNib, tone: 'neutral' },
  signature_viewed: { Icon: Eye, tone: 'neutral' },
  signature_signed: { Icon: CheckCircle, tone: 'good' },
  proposal_won: { Icon: Trophy, tone: 'good' },
  proposal_rejected: { Icon: XCircle, tone: 'bad' },
  approval_approved: { Icon: CheckCircle, tone: 'good' },
  approval_rejected: { Icon: XCircle, tone: 'bad' },
  member_joined: { Icon: UserPlus, tone: 'neutral' },
  payment_success: { Icon: CreditCard, tone: 'good' },
  payment_failed: { Icon: WarningCircle, tone: 'bad' },
  trial_ending: { Icon: WarningCircle, tone: 'bad' },
};

const TONE: Record<string, string> = {
  neutral: 'bg-[var(--accent-cream)] text-[var(--content-muted-text)]',
  good: 'bg-[var(--status-won-bg)] text-[var(--status-won-text)]',
  bad: 'bg-[var(--status-lost-bg)] text-[var(--status-lost-text)]',
};

export function getNotificationIcon(type: Notification['type']) {
  const { Icon, tone } = ICONS[type] ?? { Icon: Bell, tone: 'neutral' };
  return (
    <span className={`flex h-7 w-7 items-center justify-center rounded-[var(--radius-menu)] ${TONE[tone]}`}>
      <Icon size={15} weight="bold" />
    </span>
  );
}
