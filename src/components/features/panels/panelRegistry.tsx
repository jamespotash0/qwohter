// The panels, in one place: title, icon, unread-style count and body for each id.
import type { ComponentType } from 'react';
import { Bell, ChartBar, FileText, type Icon } from '@phosphor-icons/react';
import { useUser } from '@/auth';
import { useUnreadNotificationCount } from '@/hooks/useNotifications';
import { NotificationList } from '@/components/features/notifications/NotificationList';
import type { PanelId } from '@/stores/ui/panelsStore';
import { ProposalsPanelBody } from './ProposalsPanelBody';
import { AnalyticsPanelBody } from './AnalyticsPanelBody';

export interface PanelDef {
  title: string;
  Icon: Icon;
  Body: ComponentType;
  /** Optional badge beside the title; renders nothing when there's nothing to count. */
  Count?: ComponentType;
  /** Floating card height: fixed by default; 'auto' fits the content, up to the viewport. */
  height?: 'auto';
}

function UnreadCount() {
  const { data: unread = 0 } = useUnreadNotificationCount(useUser()?.id);
  if (unread <= 0) return null;
  return (
    <span className="rounded-full bg-[var(--brand-coral)] px-1.5 text-xs font-medium leading-5 text-white tabular-nums">{unread}</span>
  );
}

export const PANELS: Record<PanelId, PanelDef> = {
  notifications: { title: 'Notifications', Icon: Bell, Body: NotificationList, Count: UnreadCount },
  proposals: { title: 'Proposals', Icon: FileText, Body: ProposalsPanelBody },
  analytics: { title: 'Analytics', Icon: ChartBar, Body: AnalyticsPanelBody, height: 'auto' },
};
