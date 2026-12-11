// Deliveries: every tracked shipment with its live status and what's been counted, plus anything received without tracking.
import { Package, Truck } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Callout, StatusChip } from '@/components/common/backoffice';
import { ShipmentsPanel } from '@/components/features/delivery/ShipmentsPanel';
import { useReceipts } from '@/hooks/queries/useReceipts';
import { useShipments } from '@/hooks/queries/useShipments';
import { EmptyTab } from '@/components/features/board/detailRows';
import { cn } from '@/lib/utils';
import type { JobActions } from '../jobModel';

interface DeliveriesPanelProps {
  projectId: string;
  /** From `project_progress`, so the damage warning matches the overview. */
  damagedCount?: number;
  actions: Pick<JobActions, 'onShip' | 'onReceive'>;
}

export function DeliveriesPanel({ projectId, damagedCount = 0, actions }: DeliveriesPanelProps) {
  const { data: receipts = [] } = useReceipts(projectId);
  // Receipts against a shipment show on that shipment's row; these arrived with no tracking.
  const untracked = receipts.filter((r) => !r.shipment_id);
  const { data: shipments = [], isLoading } = useShipments(projectId);
  const empty = !isLoading && shipments.length === 0 && untracked.length === 0;

  return (
    <div className="space-y-4">
      {damagedCount > 0 && (
        <Callout tone="danger" title="Damaged product on this job">
          {damagedCount} unit{damagedCount === 1 ? '' : 's'} arrived damaged and are still owed. A freight claim
          has to be filed inside the carrier's window.
        </Callout>
      )}

      {empty && <EmptyTab icon={Truck} text="No shipments yet" />}
      <div className={cn('flex gap-2', empty ? 'justify-center' : 'justify-end')}>
        <Button variant="outline" size="sm" onClick={() => actions.onReceive(null)}>
          <Package className="mr-1.5 h-4 w-4" />
          Receive delivery
        </Button>
        <Button size="sm" onClick={actions.onShip}>
          <Truck className="mr-1.5 h-4 w-4" />
          Add tracking
        </Button>
      </div>

      <ShipmentsPanel projectId={projectId} onReceive={actions.onReceive} />

      {untracked.length > 0 && (
        <section>
          <h4 className="mb-2 text-sm font-medium text-[var(--content-header-text)]">Received without tracking</h4>
          <div className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700">
            {untracked.map((receipt, index) => {
              const received = receipt.receipt_lines.reduce((t, l) => t + Number(l.quantity), 0);
              const damaged = receipt.receipt_lines.reduce((t, l) => t + Number(l.quantity_damaged), 0);
              return (
                <div key={receipt.id} className={cn('px-4 py-3', index > 0 && 'border-t border-gray-100 dark:border-gray-700/50')}>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-gray-900 dark:text-gray-100">
                      {receipt.received_date}
                      {receipt.carrier ? ` · ${receipt.carrier}` : ''}
                    </p>
                    <span className="text-sm text-gray-500">{received} received</span>
                    {damaged > 0 && <StatusChip tone="danger" size="sm">{damaged} damaged</StatusChip>}
                  </div>
                  <p className="mt-0.5 text-xs text-gray-500">
                    {receipt.receipt_lines.map((l) => `${l.description} × ${Number(l.quantity)}`).join(' · ')}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
