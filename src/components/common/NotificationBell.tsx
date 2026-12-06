/** The bell: one click opens notifications as a movable card, another closes it. */

import type { MouseEvent } from 'react';
import { Bell } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { useUser } from '@/auth';
import { useUnreadNotificationCount } from '@/hooks/useNotifications';
import { usePanels } from '@/stores/ui/panelsStore';

/** Unread count and button props, shared by the sidebar row and the phone top bar. */
export function useBell() {
  const { data: unread = 0 } = useUnreadNotificationCount(useUser()?.id);
  const { open, pinned } = usePanels((s) => s.panels.notifications);
  const activeTab = usePanels((s) => s.activeTab);
  const { show, close, setPinned, setActiveTab } = usePanels.getState();

  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (open) {
      // Pinned behind another tab: bring it forward instead of closing something unseen.
      if (pinned && activeTab !== 'notifications') setActiveTab('notifications');
      else close('notifications');
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    show('notifications', { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    // Always starts movable, even if it was pinned when last closed.
    if (pinned) setPinned('notifications', false);
  };

  return {
    unread,
    badge: unread > 9 ? '9+' : String(unread),
    buttonProps: {
      type: 'button' as const,
      onClick,
      'aria-expanded': open,
      'aria-label': unread > 0 ? `Notifications (${unread} unread)` : 'Notifications',
    },
  };
}

export function NotificationBell() {
  const { unread, badge, buttonProps } = useBell();
  return (
    <Button variant="ghost" size="sm" className="relative h-9 w-9 rounded-full p-0 hover:bg-[var(--sidebar-nav-bg-hover)]" {...buttonProps}>
      <Bell size={20} weight={unread > 0 ? 'fill' : 'regular'} className="text-[var(--content-body-text)]" />
      {unread > 0 && (
        <span aria-hidden className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--sidebar-user-avatar-bg)] px-1 text-[10px] font-semibold leading-none tabular-nums text-white">
          {badge}
        </span>
      )}
    </Button>
  );
}
