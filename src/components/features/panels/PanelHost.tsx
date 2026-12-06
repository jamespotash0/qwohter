// Renders every open panel: the dock (in MainLayout's row, after <main>) and the floating cards (portaled).
import { useEffect, useState } from 'react';
import { useIsMobile } from '@/hooks/use-mobile';
import { PANEL_IDS, usePanels, type PanelId } from '@/stores/ui/panelsStore';
import { FloatingPanel, type Leaving } from './FloatingPanel';
import { PanelDock } from './PanelDock';
import { EXIT_MS, FLIGHT_MS } from './panelGeometry';
import './panels.css';

const same = (a: PanelId[], b: PanelId[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export function PanelHost() {
  // Phones have no room for a column, so pinned panels float there too.
  const isPhone = useIsMobile();
  const panels = usePanels((s) => s.panels);
  const order = usePanels((s) => s.order);
  const floating = PANEL_IDS.filter((id) => panels[id].open && (!panels[id].pinned || isPhone));
  const docked = PANEL_IDS.filter((id) => panels[id].open && panels[id].pinned && !isPhone);

  // What just left stays mounted long enough to animate out.
  const [prev, setPrev] = useState({ floating, docked });
  const [leaving, setLeaving] = useState<Partial<Record<PanelId, Leaving>>>({});
  const [fromDock, setFromDock] = useState<PanelId[]>([]);
  const [lastDocked, setLastDocked] = useState<PanelId[]>(docked);
  if (!same(prev.floating, floating) || !same(prev.docked, docked)) {
    const next = { ...leaving };
    prev.floating.filter((id) => !floating.includes(id)).forEach((id) => { next[id] = docked.includes(id) ? 'dock' : 'close'; });
    floating.forEach((id) => delete next[id]);
    setLeaving(next);
    setFromDock(floating.filter((id) => !prev.floating.includes(id) && prev.docked.includes(id)));
    if (docked.length) setLastDocked(docked);
    setPrev({ floating, docked });
  }

  const leavingKey = Object.keys(leaving).join();
  useEffect(() => {
    if (!leavingKey) return;
    const t = setTimeout(() => setLeaving({}), Math.max(EXIT_MS, FLIGHT_MS));
    return () => clearTimeout(t);
  }, [leavingKey]);

  const dockLeaving = !docked.length && lastDocked.length > 0;
  useEffect(() => {
    if (!dockLeaving) return;
    const t = setTimeout(() => setLastDocked([]), EXIT_MS);
    return () => clearTimeout(t);
  }, [dockLeaving]);

  const shown = [...new Set([...floating, ...(Object.keys(leaving) as PanelId[])])];
  // Stacking follows the last-touched order; anything never touched sits underneath.
  const z = (id: PanelId) => 50 + order.indexOf(id) + 1;

  return (
    <>
      {(docked.length > 0 || dockLeaving) && <PanelDock ids={docked.length ? docked : lastDocked} leaving={dockLeaving} />}
      {shown.map((id) => (
        <FloatingPanel key={id} id={id} z={z(id)} leaving={leaving[id]} fromDock={fromDock.includes(id)} />
      ))}
    </>
  );
}
