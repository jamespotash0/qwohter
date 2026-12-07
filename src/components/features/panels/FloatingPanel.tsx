// One floating card: dragged by its header, positioned by transform, dropped on the right edge to pin.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { usePanels, type PanelId, type Point } from '@/stores/ui/panelsStore';
import { PANELS } from './panelRegistry';
import { PanelHeader } from './PanelHeader';
import { canPin, cardHeight, cardWidth, clamp, dockPoint, maxCardHeight, PANEL_WIDTH, SNAP_ZONE, translate } from './panelGeometry';

export type Leaving = 'close' | 'dock';

interface Props {
  id: PanelId;
  z: number;
  leaving?: Leaving;
  /** Unpinned just now: start at the dock and travel out to its spot. */
  fromDock: boolean;
}

export function FloatingPanel({ id, z, leaving, fromDock: fromDockProp }: Props) {
  // Only the mount matters; reading it later would restart the enter animation.
  const [fromDock] = useState(fromDockProp);
  const panel = usePanels((s) => s.panels[id]);
  const origin = usePanels((s) => s.origins[id]);
  const { moveTo, setPinned, focus } = usePanels.getState();
  const outerRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [snapping, setSnapping] = useState(false);
  const [, setViewport] = useState(0);
  const { Body, title, height } = PANELS[id];
  const auto = height === 'auto';

  const pos = panel.pos ?? { x: 80, y: 16 };

  // Captured once, at mount: where the card grew from.
  const [transformOrigin] = useState(() => {
    if (fromDock) return 'right center';
    const home = clamp(pos);
    if (origin) return `${Math.round(origin.x - home.x)}px ${Math.round(origin.y - home.y)}px`;
    // The bell lives in the sidebar's bottom dock.
    return id === 'notifications' ? 'left bottom' : 'center';
  });

  useEffect(() => {
    const onResize = () => setViewport((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // A fit-to-content card can grow when its data lands; re-clamp so it stays on screen.
  useEffect(() => {
    if (!auto || !outerRef.current) return;
    const ro = new ResizeObserver(() => setViewport((n) => n + 1));
    ro.observe(outerRef.current);
    return () => ro.disconnect();
  }, [auto]);

  // Owns the wrapper's transform outside React, so drag frames never re-render the body.
  const first = useRef(true);
  // The spot a drag just dropped on; wins over a store value that may not have caught up yet.
  const dropped = useRef<Point | null>(null);
  useLayoutEffect(() => {
    const el = outerRef.current;
    if (!el || dragging) return;
    const home = clamp(pos, el.offsetHeight);
    const go = (to: Point) => {
      const t = translate(to);
      if (el.style.transform === t) return;
      if (!first.current || fromDock) el.dataset.moving = '';
      el.style.transform = t;
    };
    if (leaving === 'dock') {
      go(dockPoint());
    } else if (first.current) {
      // Measuring above already laid the card out at 0,0, so without this it would fly in from the corner.
      el.style.transition = 'none';
      el.style.transform = translate(fromDock ? dockPoint() : home);
      el.getBoundingClientRect(); // commit the start point before transitions come back
      el.style.transition = '';
      go(home);
    } else {
      go(dropped.current ?? home);
    }
    dropped.current = null;
    first.current = false;
  });

  const onPointerDown = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest('button') || e.button !== 0 || leaving) return;
    const el = outerRef.current!;
    const r = el.getBoundingClientRect();
    const offset = { x: e.clientX - r.left, y: e.clientY - r.top };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    // Off now, not on the next render: otherwise the first moves ease and the card trails the cursor.
    el.style.transition = 'none';
    el.style.transform = translate(r);
    setDragging(true);

    let at: Point = { x: r.left, y: r.top };
    let snap = false;
    let frame = 0;
    // High-poll mice fire faster than the screen draws; write once per frame.
    const move = (ev: PointerEvent) => {
      at = { x: ev.clientX - offset.x, y: ev.clientY - offset.y };
      const next = canPin() && ev.clientX > window.innerWidth - SNAP_ZONE;
      if (next !== snap) setSnapping((snap = next));
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; el.style.transform = translate(at); });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      cancelAnimationFrame(frame);
      el.style.transform = translate(at);
      el.style.transition = '';
      // Position first, then drop the drag state, so no render sees the old spot.
      if (snap) setPinned(id, true);
      else {
        dropped.current = clamp(at, el.offsetHeight);
        moveTo(id, dropped.current.x, dropped.current.y);
      }
      setSnapping(false);
      setDragging(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  return createPortal(
    <>
      {snapping && (
        <div
          className="panel-hint pointer-events-none fixed inset-y-2 right-2 z-40 rounded-[var(--radius-overlay)] border-2 border-dashed border-[var(--brand-coral)] bg-[var(--brand-coral)]/5"
          style={{ width: PANEL_WIDTH }}
          aria-hidden
        />
      )}
      <div
        ref={outerRef}
        className="panel-float fixed left-0 top-0"
        data-dragging={dragging || undefined}
        style={{ zIndex: z, width: cardWidth(), height: auto ? undefined : cardHeight(), pointerEvents: leaving ? 'none' : undefined }}
        onPointerDownCapture={() => focus(id)}
        onTransitionEnd={(e) => { if (e.target === e.currentTarget) delete e.currentTarget.dataset.moving; }}
      >
        <div
          role="dialog"
          aria-label={title}
          className="panel-card flex h-full flex-col overflow-hidden rounded-[var(--radius-overlay)] border border-[var(--line)] bg-[var(--content-bg)]"
          data-lifted={dragging || undefined}
          data-leaving={leaving}
          data-enter={fromDock ? 'dock' : undefined}
          style={{ transformOrigin, maxHeight: auto ? maxCardHeight() : undefined }}
        >
          <PanelHeader id={id} pinned={panel.pinned} onPointerDown={onPointerDown} />
          <Body />
        </div>
      </div>
    </>,
    document.body
  );
}
