// A panel's header: grip and title when floating, tabs when several share the dock, then pin and close.
import type { PointerEvent as ReactPointerEvent } from 'react';
import { DotsSixVertical, PushPin, PushPinSlash, X } from '@phosphor-icons/react';
import { usePanels, type PanelId } from '@/stores/ui/panelsStore';
import { PANELS } from './panelRegistry';

export const iconButton =
  'flex h-8 w-8 items-center justify-center rounded-[var(--radius-menu-item)] text-[var(--content-muted-text)] transition-colors hover:bg-gray-100 dark:hover:bg-white/5 hover:text-[var(--content-header-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-coral)]/40';

interface Props {
  id: PanelId;
  pinned: boolean;
  /** Dock only, with two or more pinned: show these as tabs. */
  tabs?: PanelId[];
  onPointerDown?: (e: ReactPointerEvent) => void;
}

export function PanelHeader({ id, pinned, tabs, onPointerDown }: Props) {
  const close = usePanels((s) => s.close);
  const setPinned = usePanels((s) => s.setPinned);
  const setActiveTab = usePanels((s) => s.setActiveTab);
  const { title, Count } = PANELS[id];

  return (
    <div
      onPointerDown={onPointerDown}
      className={`flex h-12 flex-shrink-0 items-center gap-1.5 border-b border-[var(--line)] px-2 ${onPointerDown ? 'cursor-grab touch-none select-none active:cursor-grabbing' : ''}`}
    >
      {onPointerDown && <DotsSixVertical size={16} className="text-[var(--content-muted-text)]" aria-hidden />}
      {tabs ? (
        <div role="tablist" aria-label="Pinned panels" className="flex min-w-0 items-center gap-0.5">
          {tabs.map((tab) => {
            const { Icon, title: label, Count: TabCount } = PANELS[tab];
            const active = tab === id;
            return (
              <button
                key={tab}
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab)}
                className={`flex h-8 items-center gap-1.5 rounded-[var(--radius-menu-item)] px-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-coral)]/40 ${
                  active
                    ? 'bg-gray-100 font-medium dark:bg-gray-700 text-[var(--content-header-text)]'
                    : 'text-[var(--content-muted-text)] hover:text-[var(--content-header-text)]'
                }`}
              >
                <Icon size={16} weight={active ? 'fill' : 'regular'} aria-hidden />
                {label}
                {TabCount && <TabCount />}
              </button>
            );
          })}
        </div>
      ) : (
        <>
          <h2 className={`text-sm font-semibold text-[var(--content-header-text)] ${onPointerDown ? '' : 'pl-2'}`}>{title}</h2>
          {Count && <Count />}
        </>
      )}
      <div className="ml-auto flex flex-shrink-0 items-center">
        <button className={iconButton} onClick={() => setPinned(id, !pinned)} aria-label={pinned ? `Unpin ${title}` : `Pin ${title} to the side`} title={pinned ? 'Unpin' : 'Pin to the side'}>
          {pinned ? <PushPinSlash size={16} /> : <PushPin size={16} />}
        </button>
        <button className={iconButton} onClick={() => close(id)} aria-label={`Close ${title}`}>
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
