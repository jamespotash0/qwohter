// Sizes and positions shared by floating cards and the dock.
import type { Point } from '@/stores/ui/panelsStore';

export const PANEL_WIDTH = 384;
const EDGE = 16;
// Dropping within this many px of the right edge pins the card.
export const SNAP_ZONE = 56;
// Matches the CSS: the card's exit and the flight into the dock.
export const EXIT_MS = 140;
export const FLIGHT_MS = 200;

export const cardWidth = () => Math.min(PANEL_WIDTH, window.innerWidth - EDGE * 2);
export const cardHeight = () => Math.min(560, window.innerHeight - EDGE * 2);
export const maxCardHeight = () => window.innerHeight - EDGE * 2;
export const canPin = () => window.innerWidth >= 768;

export function clamp({ x, y }: Point, height = cardHeight()): Point {
  return {
    x: Math.min(Math.max(EDGE, x), window.innerWidth - cardWidth() - EDGE),
    y: Math.min(Math.max(EDGE, y), window.innerHeight - height - EDGE),
  };
}

/** Top-left of the dock, where a pinning card flies to and an unpinned one starts from. */
export function dockPoint(): Point {
  const r = document.querySelector('[data-panel-dock]')?.getBoundingClientRect();
  return r ? { x: r.left, y: r.top } : { x: window.innerWidth - PANEL_WIDTH, y: 8 };
}

export const translate = ({ x, y }: Point) => `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
