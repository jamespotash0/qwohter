/** The notification feed: All/Unread filter, bulk actions, and the rows. Lives inside the notifications panel. */

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatDistanceToNow } from 'date-fns';
import { Bell, PushPin, X } from '@phosphor-icons/react';
import { useUser } from '@/auth';
import {
  useNotifications,
  useMarkNotificationAsRead,
  useMarkAllNotificationsAsRead,
  useDeleteNotification,
  useClearAllNotifications,
  useUnreadNotificationCount,
} from '@/hooks/useNotifications';
import { useIsMobile } from '@/hooks/use-mobile';
import { getNotificationIcon } from '@/lib/notificationDisplay';
import { usePanels } from '@/stores/ui/panelsStore';
import type { Notification } from '@/lib/types/notifications';

type Filter = 'all' | 'unread';

const textButton =
  'rounded-[var(--radius-menu-item)] px-2 py-1 text-xs font-medium text-[var(--content-muted-text)] transition-colors hover:bg-gray-100 dark:hover:bg-white/5 hover:text-[var(--content-header-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-coral)]/40';

export function NotificationList() {
  const navigate = useNavigate();
  const userId = useUser()?.id;
  const [filter, setFilter] = useState<Filter>('all');
  const setPinned = usePanels((s) => s.setPinned);
  const pinned = usePanels((s) => s.panels.notifications.pinned);
  const isPhone = useIsMobile();
  const canPin = !pinned && !isPhone; // phones have no room for a dock

  const { data: notifications = [], isLoading } = useNotifications(userId);
  const { data: unreadCount = 0 } = useUnreadNotificationCount(userId);
  const markAsRead = useMarkNotificationAsRead(userId || '');
  const markAllAsRead = useMarkAllNotificationsAsRead(userId || '');
  const deleteNotification = useDeleteNotification(userId || '');
  const clearAll = useClearAllNotifications(userId || '');

  const visible = useMemo(
    () => (filter === 'unread' ? notifications.filter((n) => !n.is_read) : notifications),
    [notifications, filter]
  );

  const openNotification = (n: Notification) => {
    if (!n.is_read) markAsRead.mutate(n.id);
    if (n.link) navigate(n.link);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-3 py-2">
        <div className="inline-flex rounded-lg bg-gray-100 p-0.5 dark:bg-gray-800" role="tablist">
          {(['all', 'unread'] as Filter[]).map((value) => (
            <button
              key={value}
              role="tab"
              aria-selected={filter === value}
              onClick={() => setFilter(value)}
              className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition-colors ${
                filter === value
                  ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white'
                  : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'
              }`}
            >
              {value}
              {value === 'unread' && unreadCount > 0 && <span className="ml-1 tabular-nums">{unreadCount}</span>}
            </button>
          ))}
        </div>
        <div className="flex items-center">
          {unreadCount > 0 && <button className={textButton} onClick={() => markAllAsRead.mutate()}>Mark all read</button>}
          {notifications.length > 0 && <button className={textButton} onClick={() => clearAll.mutate()}>Clear all</button>}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {isLoading ? (
          <p className="p-6 text-center text-sm text-[var(--content-muted-text)]">Loading…</p>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <Bell size={28} className="text-[var(--content-muted-text)] opacity-50" />
            <p className="text-sm text-[var(--content-muted-text)]">
              {filter === 'unread' ? "You're all caught up." : 'Nothing yet. Updates on your proposals and projects land here.'}
            </p>
          </div>
        ) : (
          visible.map((n) => (
            <div
              key={n.id}
              role="button"
              tabIndex={0}
              onClick={() => openNotification(n)}
              onKeyDown={(e) => { if (e.key === 'Enter') openNotification(n); }}
              className="group relative flex cursor-pointer items-start gap-3 border-b border-[var(--line)] px-4 py-3 transition-colors last:border-b-0 hover:bg-gray-50 focus-visible:bg-gray-50 focus-visible:outline-none dark:hover:bg-white/5 dark:focus-visible:bg-white/5"
            >
              {!n.is_read && <span className="absolute left-1.5 top-[18px] h-1.5 w-1.5 rounded-full bg-[var(--brand-coral)]" aria-label="Unread" />}
              <span className="flex-shrink-0">{getNotificationIcon(n.type)}</span>
              <div className="min-w-0 flex-1">
                <p className={`text-sm text-[var(--content-header-text)] ${n.is_read ? '' : 'font-semibold'}`}>{n.title}</p>
                <p className="mt-0.5 text-sm text-[var(--content-muted-text)]">{n.message}</p>
                <p className="mt-1 text-xs text-[var(--content-muted-text)] opacity-80">
                  {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                </p>
              </div>
              <button
                onClick={(e) => { e.stopPropagation(); deleteNotification.mutate(n.id); }}
                aria-label="Dismiss notification"
                className="rounded-[var(--radius-menu-item)] p-1 text-[var(--content-muted-text)] opacity-0 transition-opacity hover:bg-[var(--content-bg)] group-hover:opacity-100 focus-visible:opacity-100"
              >
                <X size={14} />
              </button>
            </div>
          ))
        )}
      </div>

      {canPin && (
        <button
          type="button"
          onClick={() => setPinned('notifications', true)}
          className="flex flex-shrink-0 items-center justify-center gap-1.5 border-t border-[var(--line)] py-3 text-sm font-medium text-[var(--brand-coral-ink)] transition-colors hover:bg-gray-50 focus-visible:bg-gray-50 focus-visible:outline-none dark:hover:bg-white/5 dark:focus-visible:bg-white/5"
        >
          <PushPin size={16} aria-hidden /> Pin panel
        </button>
      )}
    </div>
  );
}
