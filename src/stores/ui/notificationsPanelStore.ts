// Notifications panel: floating card or pinned to the right edge. Position and pin survive reloads.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface NotificationsPanelState {
  open: boolean;
  pinned: boolean;
  /** Top-left of the floating card in px; null until first placed. */
  pos: { x: number; y: number } | null;
  show: () => void;
  close: () => void;
  setPinned: (pinned: boolean) => void;
  moveTo: (x: number, y: number) => void;
}

export const useNotificationsPanel = create<NotificationsPanelState>()(
  persist(
    (set) => ({
      open: false,
      pinned: false,
      pos: null,
      show: () => set({ open: true }),
      close: () => set({ open: false }),
      setPinned: (pinned) => set({ pinned, open: true }),
      moveTo: (x, y) => set({ pos: { x, y } }),
    }),
    { name: 'qwohter:notificationsPanel' }
  )
);
