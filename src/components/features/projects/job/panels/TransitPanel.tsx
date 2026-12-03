/**
 * Transit panel: where the freight is between the factory and the site.
 * Recording the shipment is what turns a carrier's ETA into a date the
 * install schedule can be built on.
 */

import { Truck } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { ShipmentsPanel } from '@/components/features/delivery/ShipmentsPanel';
import type { JobActions } from '../jobModel';

interface TransitPanelProps {
  projectId: string;
  actions: Pick<JobActions, 'onShip' | 'onReceive'>;
}

export function TransitPanel({ projectId, actions }: TransitPanelProps) {
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={actions.onShip}>
          <Truck className="mr-1.5 h-4 w-4" />
          Record shipment
        </Button>
      </div>
      <ShipmentsPanel projectId={projectId} onReceive={actions.onReceive} />
    </div>
  );
}
