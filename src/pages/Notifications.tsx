// Old /notifications links: notifications are a panel now, so open it and go back to where you were.
import { useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useNotificationsPanel } from '@/stores/ui/notificationsPanelStore';
import { LAST_APP_PATH } from '@/components/common/layout/sidebarMotion';

const Notifications = () => {
  const show = useNotificationsPanel((s) => s.show);
  useEffect(() => show(), [show]);
  let to = '/dashboard';
  try { to = sessionStorage.getItem(LAST_APP_PATH) || to; } catch { /* private mode */ }
  if (to.startsWith('/notifications')) to = '/dashboard';
  return <Navigate to={to} replace />;
};

export default Notifications;
