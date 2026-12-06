// Side panels (notifications, proposals, analytics): each floats as a card or pins into the one right dock.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type PanelId = 'notifications' | 'proposals' | 'analytics';
export const PANEL_IDS: PanelId[] = ['notifications', 'proposals', 'analytics'];

export interface Point { x: number; y: number }

export interface PanelState {
  open: boolean;
  pinned: boolean;
  /** Top-left of the floating card in px; null until first placed. */
  pos: Point | null;
}

interface PanelsState {
  panels: Record<PanelId, PanelState>;
  /** Floating z-order, last on top. */
  order: PanelId[];
  /** The dock tab showing when several are pinned. */
  activeTab: PanelId | null;
  /** Where each card was opened from (screen px), for its transform-origin. Not persisted. */
  origins: Partial<Record<PanelId, Point>>;
  show: (id: PanelId, from?: Point) => void;
  close: (id: PanelId) => void;
  setPinned: (id: PanelId, pinned: boolean) => void;
  moveTo: (id: PanelId, x: number, y: number) => void;
  focus: (id: PanelId) => void;
  setActiveTab: (id: PanelId) => void;
}

const CASCADE = 32;
const closed: PanelState = { open: false, pinned: false, pos: null };
const raise = (order: PanelId[], id: PanelId) => [...order.filter((o) => o !== id), id];

/** A first-time card opens bottom-left, near the sidebar it came from, stepped clear of other open cards. */
export function placeNew(panels: Record<PanelId, PanelState>, id: PanelId, height: number): Point {
  const taken = PANEL_IDS.filter((p) => p !== id && panels[p].open && !panels[p].pinned).map((p) => panels[p].pos);
  const at = { x: 80, y: window.innerHeight - height - 16 };
  while (taken.some((t) => t && Math.abs(t.x - at.x) < 8 && Math.abs(t.y - at.y) < 8)) {
    at.x += CASCADE;
    at.y -= CASCADE;
  }
  return at;
}

export const usePanels = create<PanelsState>()(
  persist(
    (set) => ({
      panels: { notifications: closed, proposals: closed, analytics: closed },
      order: [],
      activeTab: null,
      origins: {},
      show: (id, from) =>
        set((s) => {
          const p = s.panels[id];
          // Opening always starts beside the sidebar, where it animates from; a dragged spot only lasts while it's open.
          const pos = (p.open && p.pos) || placeNew(s.panels, id, Math.min(560, window.innerHeight - 32));
          return {
            panels: { ...s.panels, [id]: { ...p, open: true, pos } },
            order: raise(s.order, id),
            activeTab: p.pinned ? id : s.activeTab,
            origins: { ...s.origins, [id]: from },
          };
        }),
      close: (id) =>
        set((s) => ({
          panels: { ...s.panels, [id]: { ...s.panels[id], open: false } },
          activeTab: s.activeTab === id ? nextPinned(s.panels, id) : s.activeTab,
        })),
      setPinned: (id, pinned) =>
        set((s) => {
          const panels = { ...s.panels, [id]: { ...s.panels[id], pinned, open: true } };
          return {
            panels,
            order: raise(s.order, id),
            activeTab: pinned ? id : s.activeTab === id ? nextPinned(panels, id) : s.activeTab,
          };
        }),
      moveTo: (id, x, y) => set((s) => ({ panels: { ...s.panels, [id]: { ...s.panels[id], pos: { x, y } } } })),
      focus: (id) => set((s) => (s.order[s.order.length - 1] === id ? s : { order: raise(s.order, id) })),
      setActiveTab: (id) => set({ activeTab: id }),
    }),
    {
      name: 'qwohter:panels',
      partialize: ({ panels, order, activeTab }) => ({ panels, order, activeTab }),
    }
  )
);

function nextPinned(panels: Record<PanelId, PanelState>, except: PanelId): PanelId | null {
  return PANEL_IDS.find((p) => p !== except && panels[p].open && panels[p].pinned) ?? null;
}
