/**
 * Shipment Dialog
 *
 * The moment a vendor emails "your order shipped, PRO 0123456789 via Estes".
 * Everything on this screen exists to get that email into the system in under a
 * minute, because the alternative — and the current state of the industry — is
 * that it stays in the inbox and someone phones the freight line every Tuesday.
 *
 * Two things it deliberately does not do:
 *
 *   * It does not ask for a status. Status comes from the carrier and nowhere
 *     else, so there is no field for it here at all.
 *
 *   * It does not require a manifest. A tracking number with no line list is
 *     still worth watching, and refusing to save one until someone types
 *     quantities is exactly how tracking numbers end up in a spreadsheet.
 */

import { useEffect, useState } from 'react';
import { Truck, MagicWand } from '@phosphor-icons/react';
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
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCreateShipment, useDetectCarrier } from '@/hooks/queries/useShipments';
import { InlineError } from '@/components/common/InlineError';
import {
  CARRIER_OPTIONS,
  isManualCarrierCode,
  carrierName,
  cleanLines,
  sumLines,
  canSaveShipment,
  type LineEntry,
} from '@/lib/tracking';
import { LineEntries, blankLine } from './LineEntries';

interface ShipmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  projectId: string;
}

const GROUPS: Array<'Parcel' | 'Freight' | 'Direct'> = ['Freight', 'Parcel', 'Direct'];

export function ShipmentDialog({
  open,
  onOpenChange,
  organizationId,
  projectId,
}: ShipmentDialogProps) {
  const createShipment = useCreateShipment();
  const detect = useDetectCarrier();

  const [carrierCode, setCarrierCode] = useState<string | null>(null);
  const [otherCarrier, setOtherCarrier] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [proNumber, setProNumber] = useState('');
  const [billOfLading, setBillOfLading] = useState('');
  const [shipDate, setShipDate] = useState('');
  const [pieceCount, setPieceCount] = useState('');
  const [entries, setEntries] = useState<LineEntry[]>([blankLine()]);

  const isManual = isManualCarrierCode(carrierCode) || carrierCode === '__other__';
  const isFreight =
    CARRIER_OPTIONS.find(c => c.code === carrierCode)?.group === 'Freight';

  useEffect(() => {
    if (!open) return;
    setCarrierCode(null);
    setOtherCarrier('');
    setTrackingNumber('');
    setProNumber('');
    setBillOfLading('');
    setShipDate(new Date().toISOString().slice(0, 10));
    setPieceCount('');
    setEntries([blankLine()]);
    createShipment.reset();
  }, [open]);

  const totals = sumLines(entries);
  // Several numbers (one per line, or comma-separated) become one tracked shipment each.
  const numbers = [...new Set(trackingNumber.split(/[\s,;]+/).map(n => n.trim()).filter(Boolean))];

  /**
   * Carrier detection, on leaving the number field.
   *
   * Only ever fills a carrier the user has not chosen. Overwriting a deliberate
   * choice with a guess is how a correct entry silently becomes a wrong one.
   */
  const handleDetect = async () => {
    const number = (numbers[0] ?? proNumber).trim();
    if (!number || carrierCode) return;

    const candidates = await detect.mutateAsync(number);
    const match = candidates.find(code => CARRIER_OPTIONS.some(c => c.code === code));
    if (match) setCarrierCode(match);
  };

  const resolvedCode = carrierCode === '__other__' ? null : carrierCode;
  const canSave =
    canSaveShipment({
      carrierCode: carrierCode === '__other__' ? otherCarrier.trim() || null : carrierCode,
      trackingNumber: numbers[0] ?? '',
      proNumber,
      isManual,
    }) && !createShipment.isPending;

  const handleSave = async () => {
    try {
      // One per number; the PRO, bill of lading and manifest describe the load, so they go on the first.
      for (const [i, number] of (numbers.length ? numbers : [null]).entries()) {
        await createShipment.mutateAsync({
          shipment: {
            organization_id: organizationId,
            project_id: projectId,
            carrier_code: resolvedCode,
            carrier_name:
              carrierCode === '__other__'
                ? otherCarrier.trim() || null
                : carrierName(carrierCode, null),
            tracking_number: number,
            pro_number: i === 0 ? proNumber.trim() || null : null,
            bill_of_lading: i === 0 ? billOfLading.trim() || null : null,
            ship_date: shipDate || null,
            piece_count: pieceCount ? Number(pieceCount) : null,
            // A carrier with nobody to ask is recorded as manual, so the poller
            // never spends a lookup on it and the UI never shows it as stale.
            tracking_provider: isManual ? 'manual' : undefined,
          },
          lines: i === 0 ? cleanLines(entries).map(({ description, quantity }) => ({ description, quantity })) : [],
        });
        // Saved ones leave the box, so a retry after a failure doesn't add them twice.
        setTrackingNumber(numbers.slice(i + 1).join('\n'));
        if (i === 0) { setProNumber(''); setBillOfLading(''); setEntries([blankLine()]); }
      }
      onOpenChange(false);
    } catch {
      // Shown inline from createShipment.error; keep the dialog open.
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add tracking</DialogTitle>
          <DialogDescription>
            Status, ETA, and scans come from the carrier once this is saved — there
            is nothing to type for those.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Carrier</Label>
              <Select
                value={carrierCode ?? ''}
                onValueChange={value => setCarrierCode(value)}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Who has it…" />
                </SelectTrigger>
                <SelectContent>
                  {GROUPS.map(group => (
                    <SelectGroup key={group}>
                      <SelectLabel>{group}</SelectLabel>
                      {CARRIER_OPTIONS.filter(c => c.group === group).map(c => (
                        <SelectItem key={c.code} value={c.code}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                  <SelectGroup>
                    <SelectLabel>Not listed</SelectLabel>
                    <SelectItem value="__other__">Someone else…</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            {carrierCode === '__other__' ? (
              <div className="space-y-1.5">
                <Label htmlFor="shp-other" className="text-xs">Carrier name</Label>
                <Input
                  id="shp-other"
                  value={otherCarrier}
                  onChange={e => setOtherCarrier(e.target.value)}
                  placeholder="e.g. Southeastern Freight Lines"
                  className="h-9"
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="shp-ship-date" className="text-xs">Shipped</Label>
                <Input
                  id="shp-ship-date"
                  type="date"
                  value={shipDate}
                  onChange={e => setShipDate(e.target.value)}
                  className="h-9"
                />
              </div>
            )}
          </div>

          {isManual ? (
            <p className="rounded-[var(--radius-menu)] border border-dashed border-[var(--line)] px-3 py-2.5 text-xs text-[var(--content-muted-text)]">
              This carrier has no tracking service to ask, so its status is
              yours to move by hand. Recording it here still puts the delivery on
              the job, the schedule, and the receiving screen.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="shp-pro" className="text-xs">
                  PRO number{isFreight && <span className="text-[var(--content-muted-text)]"> · freight</span>}
                </Label>
                <Input
                  id="shp-pro"
                  value={proNumber}
                  onChange={e => setProNumber(e.target.value)}
                  onBlur={handleDetect}
                  placeholder="e.g. 0982-114567"
                  className="h-9"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="shp-tracking" className="text-xs">
                  Tracking numbers<span className="text-[var(--content-muted-text)]"> · one per line</span>
                </Label>
                <Textarea
                  id="shp-tracking"
                  value={trackingNumber}
                  onChange={e => setTrackingNumber(e.target.value)}
                  onBlur={handleDetect}
                  placeholder={'e.g. 1Z999AA10123456784\n1Z999AA10123456791'}
                  rows={2}
                  className="min-h-9 resize-y py-1.5 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="shp-bol" className="text-xs">Bill of lading</Label>
                <Input
                  id="shp-bol"
                  value={billOfLading}
                  onChange={e => setBillOfLading(e.target.value)}
                  placeholder="e.g. 4471-0932"
                  className="h-9"
                />
              </div>
            </div>
          )}

          {detect.isPending && (
            <p className="flex items-center gap-1.5 text-xs text-[var(--content-muted-text)]">
              <MagicWand className="w-3.5 h-3.5" />
              Working out who has it…
            </p>
          )}

          {!isManual && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="shp-pieces" className="text-xs">Pieces</Label>
                <Input
                  id="shp-pieces"
                  type="number"
                  min={1}
                  value={pieceCount}
                  onChange={e => setPieceCount(e.target.value)}
                  placeholder="e.g. 6"
                  className="h-9 tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="shp-ship-date-2" className="text-xs">Shipped</Label>
                <Input
                  id="shp-ship-date-2"
                  type="date"
                  value={shipDate}
                  onChange={e => setShipDate(e.target.value)}
                  className="h-9"
                />
              </div>
            </div>
          )}

          {/* The manifest. Optional throughout. */}
          <div className="space-y-1.5">
            <p className="text-xs font-medium">
              What the vendor says is on it
              <span className="ml-1.5 font-normal text-[var(--content-muted-text)]">
                optional — receiving counts it again anyway
              </span>
            </p>
            <LineEntries lines={entries} onChange={setEntries} quantityLabel="Shipped" />
          </div>
        </div>

        <InlineError message={createShipment.error?.message} />

        <DialogFooter className="items-center gap-3 sm:justify-between">
          <span className="text-sm text-[var(--content-muted-text)]">
            <Truck className="inline w-4 h-4 mr-1.5 -mt-0.5" />
            {totals.quantity > 0 ? (
              <>
                <span className="tabular-nums font-medium text-[var(--content-header-text)]">
                  {totals.quantity}
                </span>{' '}
                across {totals.lineCount} line{totals.lineCount === 1 ? '' : 's'}
              </>
            ) : (
              'No manifest — the number alone is enough'
            )}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={!canSave}>
              {createShipment.isPending ? 'Adding…' : numbers.length > 1 ? `Add ${numbers.length} shipments` : 'Add tracking'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default ShipmentDialog;
