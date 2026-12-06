/**
 * Receive Dialog
 *
 * What came off the truck. Counting a tracked shipment pre-fills its manifest,
 * because a full delivery is the common case; everything stays editable.
 *
 * Damage sits beside the received count rather than replacing it: damaged
 * product is still owed, and a job must not look complete while broken
 * product sits in the warehouse.
 */

import { useEffect, useState } from 'react';
import { Warning, Package } from '@phosphor-icons/react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCreateReceipt } from '@/hooks/queries/useReceipts';
import { useShipmentLines } from '@/hooks/queries/useShipments';
import { cleanLines, sumLines, type LineEntry } from '@/lib/tracking';
import { InlineError } from '@/components/common/InlineError';
import { LineEntries, blankLine } from './LineEntries';

interface ReceiveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  projectId: string;
  /** The shipment being counted, so "carrier said delivered" and "we counted it" can be compared. */
  shipmentId?: string | null;
}

export function ReceiveDialog({
  open,
  onOpenChange,
  organizationId,
  projectId,
  shipmentId,
}: ReceiveDialogProps) {
  const { data: shipmentLines = [], isFetched } = useShipmentLines(shipmentId ?? undefined);
  const createReceipt = useCreateReceipt();

  const [receivedDate, setReceivedDate] = useState('');
  const [carrier, setCarrier] = useState('');
  const [billOfLading, setBillOfLading] = useState('');
  const [damageNotes, setDamageNotes] = useState('');
  const [entries, setEntries] = useState<LineEntry[]>([blankLine()]);

  useEffect(() => {
    if (!open) return;
    setReceivedDate(new Date().toISOString().slice(0, 10));
    setCarrier('');
    setBillOfLading('');
    setDamageNotes('');
    setEntries([blankLine()]);
    createReceipt.reset();
  }, [open]);

  // The manifest arrives after the dialog opens; seed once it does.
  useEffect(() => {
    if (!open || !shipmentId || !isFetched || shipmentLines.length === 0) return;
    setEntries(
      shipmentLines.map(l => ({ description: l.description, quantity: String(l.quantity), damaged: '' }))
    );
  }, [open, shipmentId, isFetched, shipmentLines]);

  const totals = sumLines(entries);
  const canSave = totals.lineCount > 0 && !createReceipt.isPending;

  const handleSave = async () => {
    const byDescription = new Map(shipmentLines.map(l => [l.description, l.proposal_line_id]));
    try {
      await createReceipt.mutateAsync({
        receipt: {
          organization_id: organizationId,
          project_id: projectId,
          shipment_id: shipmentId ?? null,
          received_date: receivedDate || null,
          carrier: carrier.trim() || null,
          bill_of_lading: billOfLading.trim() || null,
        },
        lines: cleanLines(entries).map(l => ({
          ...l,
          damage_notes: l.quantity_damaged > 0 ? damageNotes.trim() || null : null,
          proposal_line_id: byDescription.get(l.description) ?? null,
        })),
      });
      onOpenChange(false);
    } catch {
      // Shown inline from createReceipt.error; keep the dialog open.
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Receive delivery</DialogTitle>
          <DialogDescription>
            Count what came off the truck. Damaged product is recorded but stays
            owed, because it still has to be delivered.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rcv-date" className="text-xs">Received</Label>
              <Input
                id="rcv-date"
                type="date"
                value={receivedDate}
                onChange={e => setReceivedDate(e.target.value)}
                className="h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rcv-carrier" className="text-xs">Carrier</Label>
              <Input
                id="rcv-carrier"
                value={carrier}
                onChange={e => setCarrier(e.target.value)}
                placeholder="e.g. ABF, Estes"
                className="h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rcv-bol" className="text-xs">Bill of lading</Label>
              <Input
                id="rcv-bol"
                value={billOfLading}
                onChange={e => setBillOfLading(e.target.value)}
                placeholder="e.g. 4471-0932"
                className="h-9"
              />
            </div>
          </div>

          <LineEntries lines={entries} onChange={setEntries} quantityLabel="Received" withDamage />

          {totals.damaged > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="rcv-damage" className="text-xs">Damage notes</Label>
              <Input
                id="rcv-damage"
                value={damageNotes}
                onChange={e => setDamageNotes(e.target.value)}
                placeholder="e.g. Two panels with crushed edges"
                className="h-9"
              />
            </div>
          )}

          {totals.damaged > 0 && (
            <div className="rounded-[var(--radius-menu)] border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-3">
              <div className="flex items-start gap-2">
                <Warning className="w-4 h-4 mt-0.5 text-red-600 dark:text-red-400 shrink-0" />
                <p className="text-sm text-red-800 dark:text-red-300">
                  <span className="font-medium">
                    {totals.damaged} damaged
                  </span>{' '}
                  — still owed on the job, and worth a freight claim while the
                  carrier&rsquo;s window is open. Photograph it and attach the
                  photos to the job.
                </p>
              </div>
            </div>
          )}
        </div>

        <InlineError message={createReceipt.error?.message} />

        <DialogFooter className="items-center gap-3 sm:justify-between">
          <span className="text-sm text-[var(--content-muted-text)]">
            <Package className="inline w-4 h-4 mr-1.5 -mt-0.5" />
            <span className="tabular-nums font-medium text-[var(--content-header-text)]">
              {totals.quantity}
            </span>{' '}
            received
            {totals.damaged > 0 && (
              <>
                {', '}
                <span className="tabular-nums font-medium text-red-600 dark:text-red-400">
                  {totals.damaged}
                </span>{' '}
                damaged
              </>
            )}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={!canSave}>
              {createReceipt.isPending ? 'Recording…' : 'Record delivery'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default ReceiveDialog;
