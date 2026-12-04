/**
 * Job model: the job header's reading of `project_progress` — what is wrong,
 * the delivery and install counts, and which stage carries a badge. Kept apart
 * from the components so it is testable without rendering.
 */

import type { MoneyTile, JobStage } from '@/components/common/backoffice';

/** The numbers the header reads. Structural, so tests need no database row. */
export interface ProgressLike {
  open_change_orders?: number | string | null;
  qty_damaged?: number | string | null;
  qty_shipped?: number | string | null;
  qty_received?: number | string | null;
  qty_installed?: number | string | null;
  shipment_count?: number | string | null;
  site_visit_count?: number | string | null;
  open_tasks?: number | string | null;
}

// Postgres numerics arrive as strings through PostgREST.
const num = (value: number | string | null | undefined): number => Number(value ?? 0);

const plural = (count: number, singular: string): string =>
  `${count} ${count === 1 ? singular : `${singular}s`}`;

/** What needs a person, worst first: money already lost, then a waiting answer. */
export function jobAttention(progress: ProgressLike | null | undefined): string[] {
  if (!progress) return [];
  const items: string[] = [];

  const damaged = num(progress.qty_damaged);
  if (damaged > 0) items.push(`${plural(damaged, 'unit')} damaged and still owed`);

  const openChanges = num(progress.open_change_orders);
  if (openChanges > 0) items.push(`${plural(openChanges, 'change order')} awaiting an answer`);

  return items;
}

/** Rail badges. Zero means no badge; the rail declines to draw it. */
export function stageCounts(
  progress: ProgressLike | null | undefined
): Partial<Record<JobStage, number>> {
  if (!progress) return {};
  return { Receiving: num(progress.qty_damaged) };
}

/** The counts at the top of a job, summed from shipment, receipt and work-order lines. */
export function jobTiles(progress: ProgressLike | null | undefined): MoneyTile[] {
  return [
    {
      label: 'Shipped',
      value: num(progress?.qty_shipped),
      hint: plural(num(progress?.shipment_count), 'shipment'),
    },
    { label: 'Received', value: num(progress?.qty_received) },
    { label: 'Damaged', value: num(progress?.qty_damaged) },
    {
      label: 'Installed',
      value: num(progress?.qty_installed),
      hint: plural(num(progress?.site_visit_count), 'site visit'),
    },
  ];
}

export type JobActionKey = 'addShipment' | 'receive' | 'scheduleWork' | 'createBilling';

/** The header's single primary action for each stage. */
export const STAGE_ACTION_KEYS: Record<JobStage, JobActionKey> = {
  Won: 'addShipment',
  'Awaiting delivery': 'receive',
  Receiving: 'scheduleWork',
  Installing: 'scheduleWork',
  'Ready to bill': 'createBilling',
};

/**
 * Callbacks a stage panel can raise. The page owns the dialogs, so receiving
 * opened from a shipment and from the receiving panel is one dialog.
 */
export interface JobActions {
  onShip: () => void;
  onReceive: (shipmentId: string | null) => void;
  onScheduleWork: () => void;
  onCompleteWorkOrder: (workOrderId: string) => void;
}
