// The right dock: one 384px column for every pinned panel, tabbed when there's more than one.
import { usePanels, type PanelId } from '@/stores/ui/panelsStore';
import { PANELS } from './panelRegistry';
import { PanelHeader } from './PanelHeader';

export function PanelDock({ ids, leaving }: { ids: PanelId[]; leaving: boolean }) {
  const activeTab = usePanels((s) => s.activeTab);
  const active = activeTab && ids.includes(activeTab) ? activeTab : (ids[0] as PanelId);
  const { Body, title } = PANELS[active];
  return (
    <aside
      data-panel-dock
      data-leaving={leaving || undefined}
      className="panel-dock ml-2 hidden w-[384px] flex-shrink-0 flex-col overflow-hidden rounded-tl-lg border-l border-[var(--line)] bg-[var(--content-bg)] md:flex"
      aria-label={ids.length > 1 ? 'Pinned panels' : title}
    >
      <PanelHeader id={active} pinned tabs={ids.length > 1 ? ids : undefined} />
      {/* Keyed so a tab switch starts its body fresh rather than reusing another panel's state. */}
      <Body key={active} />
    </aside>
  );
}
