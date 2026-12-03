/**
 * Receiving panel: what has been counted onto this job. Damage leads, because
 * a freight claim has a window that closes.
 */

import { Package } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Callout, EmptyState, StatusChip } from '@/components/common/backoffice';
import { useReceipts } from '@/hooks/queries/useReceipts';
import { cn } from '@/lib/utils';
import type { JobActions } from '../jobModel';

interface ReceivingPanelProps {
  projectId: string;
  /** From `project_progress`, so the damage warning matches the header. */
  damagedCount?: number;
  actions: Pick<JobActions, 'onReceive'>;
}

export function ReceivingPanel({ projectId, damagedCount = 0, actions }: ReceivingPanelProps) {
  const { data: receipts = [] } = useReceipts(projectId);

  return (
    <div className="space-y-3">
      {damagedCount > 0 && (
        <Callout tone="danger" title="Damaged product on this job">
          {damagedCount} unit{damagedCount === 1 ? '' : 's'} arrived damaged and are
          still owed. A freight claim has to be filed inside the carrier's window.
        </Callout>
      )}

      <div className="flex justify-end">
        <Button size="sm" onClick={() => actions.onReceive(null)}>
          <Package className="mr-1.5 h-4 w-4" />
          Receive delivery
        </Button>
      </div>

      {receipts.length === 0 ? (
        <EmptyState
          icon={Package}
          title="Nothing received yet"
          description="Record a delivery when it arrives, or receive a tracked shipment from In transit."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700">
          {receipts.map((receipt, index) => {
            const received = receipt.receipt_lines.reduce((t, l) => t + Number(l.quantity), 0);
            const damaged = receipt.receipt_lines.reduce((t, l) => t + Number(l.quantity_damaged), 0);
            return (
              <div
                key={receipt.id}
                className={cn(
                  'px-4 py-3',
                  index > 0 && 'border-t border-gray-100 dark:border-gray-700/50'
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-gray-900 dark:text-gray-100">
                    {receipt.received_date}
                    {receipt.carrier ? ` · ${receipt.carrier}` : ''}
                  </p>
                  <span className="text-sm text-gray-500">{received} received</span>
                  {damaged > 0 && (
                    <StatusChip tone="danger" size="sm">
                      {damaged} damaged
                    </StatusChip>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-gray-500">
                  {receipt.receipt_lines
                    .map(l => `${l.description} × ${Number(l.quantity)}`)
                    .join(' · ')}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
