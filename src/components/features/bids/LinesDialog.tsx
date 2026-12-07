/** A variation's lines with cost and price. Click one to fix its quantity, cost or description. */

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { BidLine } from '@/services/bidsService';
import type { Priced } from '@shared/bid/types.ts';
import { LinesPanel } from './LinesPanel';

interface Props {
  open: boolean;
  onClose: () => void;
  name: string | null;
  bidId: string;
  variationId: string | undefined;
  lines: BidLine[];
  /** Today's lines at the applied rules, so an edit shows its price at once. */
  livePrice: Priced;
  locked: boolean;
}

export function LinesDialog({ open, onClose, name, bidId, variationId, lines, livePrice, locked }: Props) {
  const priced = livePrice.variations.find(v => v.variationId === variationId)?.lines ?? [];
  return (
    <Dialog open={open} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[85dvh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Lines{name ? `, ${name}` : ''}</DialogTitle>
          <DialogDescription>{locked ? 'This proposal is closed, so its lines can no longer be changed.' : 'Click a line to fix its quantity, cost or description. Then apply a price in the chat to save it to the proposal.'}</DialogDescription>
        </DialogHeader>
        <div className="overflow-x-auto">
          <LinesPanel
            lines={lines.filter(l => l.variation_id === variationId)}
            bidId={bidId}
            sells={new Map(priced.filter(l => l.lineId).map(l => [l.lineId!, l.sellCents]))}
            added={priced.filter(l => !l.lineId)}
            locked={locked}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
