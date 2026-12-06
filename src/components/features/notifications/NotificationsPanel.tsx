/** Notifications as a card: drag it anywhere, pin it to the right edge (button or drop on the edge), or close it. */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { DotsSixVertical, PushPin, PushPinSlash, X } from '@phosphor-icons/react';
import { useUser } from '@/auth';
import { useUnreadNotificationCount } from '@/hooks/useNotifications';
import { useNotificationsPanel } from '@/stores/ui/notificationsPanelStore';
import { NotificationList } from './NotificationList';

const WIDTH = 384;
const EDGE = 16;
// Dropping within this many px of the right edge pins the card.
const SNAP_ZONE = 56;

const iconButton =
  'flex h-8 w-8 items-center justify-center rounded-[var(--radius-menu-item)] text-[var(--content-muted-text)] transition-colors hover:bg-[var(--accent-cream)] hover:text-[var(--content-header-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-coral)]/40';

function cardHeight() {
  return Math.min(560, window.innerHeight - EDGE * 2);
}

function clamp(x: number, y: number) {
  const w = Math.min(WIDTH, window.innerWidth - EDGE * 2);
  return {
    x: Math.min(Math.max(EDGE, x), window.innerWidth - w - EDGE),
    y: Math.min(Math.max(EDGE, y), window.innerHeight - cardHeight() - EDGE),
  };
}

function Header({ pinned, onPointerDown }: { pinned: boolean; onPointerDown?: (e: ReactPointerEvent) => void }) {
  const { close, setPinned } = useNotificationsPanel();
  const { data: unread = 0 } = useUnreadNotificationCount(useUser()?.id);
  return (
    <div
      onPointerDown={onPointerDown}
      className={`flex h-12 flex-shrink-0 items-center gap-1.5 border-b border-[var(--line)] pl-2 pr-2 ${pinned ? '' : 'cursor-grab touch-none select-none active:cursor-grabbing'}`}
    >
      {!pinned && <DotsSixVertical size={16} className="text-[var(--content-muted-text)]" aria-hidden />}
      <h2 className={`text-sm font-semibold text-[var(--content-header-text)] ${pinned ? 'pl-2' : ''}`}>Notifications</h2>
      {unread > 0 && (
        <span className="rounded-full bg-[var(--brand-coral)] px-1.5 text-xs font-medium leading-5 text-white tabular-nums">{unread}</span>
      )}
      <div className="ml-auto flex items-center">
        <button className={iconButton} onClick={() => setPinned(!pinned)} aria-label={pinned ? 'Unpin panel' : 'Pin to the side'} title={pinned ? 'Unpin' : 'Pin to the side'}>
          {pinned ? <PushPinSlash size={16} /> : <PushPin size={16} />}
        </button>
        <button className={iconButton} onClick={close} aria-label="Close notifications">
          <X size={16} />
        </button>
      </div>
    </div>
  );
}

function FloatingCard({ phoneOnly = false }: { phoneOnly?: boolean }) {
  const { pos, moveTo, setPinned } = useNotificationsPanel();
  const [, rerender] = useState(0);
  const [drag, setDrag] = useState<{ dx: number; dy: number; x: number; y: number; px: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  // Keep the card on screen when the window shrinks.
  useEffect(() => {
    const onResize = () => rerender((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // First open: just right of the sidebar rail, near the dock it came from.
  const base = pos ?? { x: 80, y: window.innerHeight - cardHeight() - EDGE };
  const at = clamp(drag ? drag.x : base.x, drag ? drag.y : base.y);
  const canPin = window.innerWidth >= 768;
  const snapping = !!drag && canPin && drag.px > window.innerWidth - SNAP_ZONE;

  const onPointerDown = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const r = cardRef.current!.getBoundingClientRect();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ dx: e.clientX - r.left, dy: e.clientY - r.top, x: r.left, y: r.top, px: e.clientX });
  };

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) =>
      setDrag((d) => (d ? { ...d, x: e.clientX - d.dx, y: e.clientY - d.dy, px: e.clientX } : d));
    const up = (e: PointerEvent) => {
      setDrag((d) => {
        if (d) {
          if (window.innerWidth >= 768 && e.clientX > window.innerWidth - SNAP_ZONE) setPinned(true);
          else { const c = clamp(d.x, d.y); moveTo(c.x, c.y); }
        }
        return null;
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!drag]);

  return createPortal(
    <>
      {snapping && (
        <div className="pointer-events-none fixed inset-y-2 right-2 z-40 w-[384px] rounded-[var(--radius-overlay)] border-2 border-dashed border-[var(--brand-coral)] bg-[var(--brand-coral)]/5" aria-hidden />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-label="Notifications"
        className={`fixed z-50 flex flex-col overflow-hidden rounded-[var(--radius-overlay)] border border-[var(--line)] bg-[var(--content-bg)] shadow-[var(--overlay-shadow)] animate-in fade-in-0 zoom-in-95 duration-150 ${phoneOnly ? 'md:hidden' : ''}`}
        style={{ left: at.x, top: at.y, width: Math.min(WIDTH, window.innerWidth - EDGE * 2), height: cardHeight() }}
      >
        <Header pinned={false} onPointerDown={onPointerDown} />
        <NotificationList />
      </div>
    </>,
    document.body
  );
}

/** Rendered once by MainLayout, after the content panel, so the pinned column sits in the row. */
export function NotificationsPanel() {
  const { open, pinned } = useNotificationsPanel();
  if (!open) return null;
  return (
    <>
      {pinned && (
        <aside className="ml-2 hidden w-[384px] flex-shrink-0 flex-col overflow-hidden rounded-tl-lg border-l border-[var(--line)] bg-[var(--content-bg)] md:flex" aria-label="Notifications">
          <Header pinned />
          <NotificationList />
        </aside>
      )}
      {/* Phones have no room for a column, so a pinned panel floats there too. */}
      <FloatingCard phoneOnly={pinned} />
    </>
  );
}
