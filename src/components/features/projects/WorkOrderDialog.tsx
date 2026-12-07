/**
 * Site Visit Dialog
 *
 * Crews a day of site work. Lines (what this visit installs) are free text
 * and optional: a punch or service visit may have none.
 *
 * Site access is a required-feeling field rather than a footnote. Dock hours,
 * elevator reservations, and certificate-of-insurance requirements are what
 * actually turn a crew away at the door, and a dispatcher who has to go looking
 * for them will not.
 *
 * Double-booking is refused by the database, not by a check here. This dialog's
 * job is to say which crew is unavailable when that happens, rather than
 * showing a constraint name.
 */

import { useEffect, useState } from 'react';
import { Warning, Users } from '@phosphor-icons/react';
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
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  useCrews,
  useCreateWorkOrder,
  type WorkType,
} from '@/hooks/queries/useWorkOrders';
import { cn } from '@/lib/utils';
import { CrewDoubleBookedError } from '@/services/workOrdersService';
import { InlineError } from '@/components/common/InlineError';
import { LineEntries, blankLine } from '@/components/features/delivery/LineEntries';
import { cleanLines, type LineEntry } from '@/lib/tracking';

/**
 * Typed as WorkType so the compiler holds this list against the database's
 * CHECK constraint. An earlier hand-written version had 'Install', which is not
 * a valid value — every save would have been rejected at runtime.
 */
const WORK_TYPES: WorkType[] = [
  'Installation',
  'Delivery',
  'Delivery and Installation',
  'Punch',
  'Service',
  'Pickup',
];

/** A crew, or a named subcontractor. Never both — the database forbids it. */
const SUBCONTRACT = '__subcontract__';

interface WorkOrderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  projectId: string;
  /** Prefills the site block, so a PM is not retyping the delivery address. */
  defaultSite?: {
    name?: string | null;
    city?: string | null;
    state?: string | null;
  };
  /** yyyy-MM-dd, e.g. a delivery's ETA when booking from the calendar. */
  defaultDate?: string;
  defaultWorkType?: WorkType;
}

export function WorkOrderDialog({
  open,
  onOpenChange,
  organizationId,
  projectId,
  defaultSite,
  defaultDate,
  defaultWorkType = 'Installation',
}: WorkOrderDialogProps) {
  const { data: crews = [] } = useCrews(organizationId);
  const createWorkOrder = useCreateWorkOrder();
  const isDoubleBooked = createWorkOrder.error instanceof CrewDoubleBookedError;

  const [workType, setWorkType] = useState<WorkType>('Installation');
  const [performer, setPerformer] = useState<string>('');
  const [subName, setSubName] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [siteName, setSiteName] = useState('');
  const [siteCity, setSiteCity] = useState('');
  const [siteState, setSiteState] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [accessNotes, setAccessNotes] = useState('');
  const [entries, setEntries] = useState<LineEntry[]>([blankLine()]);

  useEffect(() => {
    if (!open) return;
    createWorkOrder.reset();
    setWorkType(defaultWorkType);
    setPerformer('');
    setSubName('');
    setStart(defaultDate ? `${defaultDate}T08:00` : '');
    setEnd(defaultDate ? `${defaultDate}T16:00` : '');
    setSiteName(defaultSite?.name ?? '');
    setSiteCity(defaultSite?.city ?? '');
    setSiteState(defaultSite?.state ?? '');
    setContactName('');
    setContactPhone('');
    setAccessNotes('');
    setEntries([blankLine()]);
  }, [open, defaultSite?.name, defaultSite?.city, defaultSite?.state, defaultDate, defaultWorkType]);

  const isSubcontract = performer === SUBCONTRACT;
  const scheduling = start.trim() !== '' || end.trim() !== '';

  const lines = cleanLines(entries).map(({ description, quantity }) => ({ description, quantity }));

  // The database requires a scheduled site visit to name a performer and both
  // ends of the window; say so here rather than letting it reject the save.
  const missingForSchedule =
    scheduling && (!start || !end || (!performer || (isSubcontract && !subName.trim())));

  const canSave = !missingForSchedule && !createWorkOrder.isPending;

  const handleSave = async () => {
    try {
      await createWorkOrder.mutateAsync({
        workOrder: {
          organization_id: organizationId,
          project_id: projectId,
          work_type: workType,
          status: scheduling ? ('Scheduled' as never) : ('Draft' as never),
          crew_id: isSubcontract || !performer ? null : performer,
          subcontractor_name: isSubcontract ? subName.trim() : null,
          scheduled_start: start || null,
          scheduled_end: end || null,
          site_name: siteName.trim() || null,
          site_city: siteCity.trim() || null,
          site_state: siteState.trim() || null,
          site_contact_name: contactName.trim() || null,
          site_contact_phone: contactPhone.trim() || null,
          access_notes: accessNotes.trim() || null,
        },
        lines,
      });
      onOpenChange(false);
    } catch {
      // Shown inline: double-booking under the crew picker, anything else above the buttons.
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Schedule site work</DialogTitle>
          <DialogDescription>
            Who is going, when, and what they are installing. Leave the dates
            blank to save a draft.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Work type</Label>
              <Select
                value={workType}
                onValueChange={v => setWorkType(v as WorkType)}
              >
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {WORK_TYPES.map(t => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wo-start" className="text-xs">Start</Label>
              <Input
                id="wo-start"
                type="datetime-local"
                value={start}
                onChange={e => setStart(e.target.value)}
                className="h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wo-end" className="text-xs">End</Label>
              <Input
                id="wo-end"
                type="datetime-local"
                value={end}
                onChange={e => setEnd(e.target.value)}
                className="h-9"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Performed by</Label>
              <Select
                value={performer}
                onValueChange={value => {
                  setPerformer(value);
                  createWorkOrder.reset();
                }}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Pick who is going" />
                </SelectTrigger>
                <SelectContent>
                  {crews.map(crew => (
                    <SelectItem key={crew.id} value={crew.id}>
                      {crew.size > 1 ? `${crew.name} · ${crew.size}` : crew.name}
                    </SelectItem>
                  ))}
                  <SelectItem value={SUBCONTRACT}>A subcontractor</SelectItem>
                </SelectContent>
              </Select>
              {isDoubleBooked && <InlineError message={createWorkOrder.error?.message} />}
            </div>
            {isSubcontract && (
              <div className="space-y-1.5">
                <Label htmlFor="wo-sub" className="text-xs">Subcontractor</Label>
                <Input
                  id="wo-sub"
                  value={subName}
                  onChange={e => setSubName(e.target.value)}
                  placeholder="e.g. Bayshore Install Co."
                  className="h-9"
                />
              </div>
            )}
          </div>

          {/* What actually sinks an install day. */}
          <div className="rounded-[var(--radius-menu)] border border-[var(--line)] p-3 space-y-3">
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--content-muted-text)]">
              Site
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="wo-site" className="text-xs">Name</Label>
                <Input placeholder="e.g. 1200 Bayshore Blvd" id="wo-site" value={siteName} onChange={e => setSiteName(e.target.value)} className="h-9" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wo-city" className="text-xs">City</Label>
                <Input placeholder="e.g. Tampa" id="wo-city" value={siteCity} onChange={e => setSiteCity(e.target.value)} className="h-9" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wo-state" className="text-xs">State</Label>
                <Input placeholder="e.g. FL" id="wo-state" value={siteState} onChange={e => setSiteState(e.target.value)} className="h-9" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="wo-contact" className="text-xs">Site contact</Label>
                <Input placeholder="e.g. Dana Ruiz" id="wo-contact" value={contactName} onChange={e => setContactName(e.target.value)} className="h-9" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wo-phone" className="text-xs">Phone</Label>
                <Input placeholder="(813) 555-0142" id="wo-phone" value={contactPhone} onChange={e => setContactPhone(e.target.value)} className="h-9" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wo-access" className="text-xs">
                Access notes
              </Label>
              <Textarea
                id="wo-access"
                value={accessNotes}
                onChange={e => setAccessNotes(e.target.value)}
                rows={2}
                placeholder="Dock hours, elevator reservation, COI requirements, parking — what turns a crew away at the door"
              />
            </div>
          </div>

          {/* Lines */}
          <div className="space-y-1.5">
            <p className="text-xs font-medium">
              What this visit installs
              <span className="ml-1.5 font-normal text-[var(--content-muted-text)]">optional</span>
            </p>
            <LineEntries lines={entries} onChange={setEntries} quantityLabel="Quantity" />
          </div>

          {missingForSchedule && (
            <div className="flex items-start gap-2 rounded-[var(--radius-menu)] border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-3">
              <Warning className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <p className="text-sm text-amber-800 dark:text-amber-300">
                A scheduled site visit needs a start, an end, and somebody to do
                it. Leave the dates blank to save it as a draft instead.
              </p>
            </div>
          )}

          {!accessNotes.trim() && (
            <p className="flex items-center gap-1.5 text-xs text-[var(--content-muted-text)]">
              <Users className="h-3.5 w-3.5" />
              No access notes yet — this is the field crews most often need and
              most often do not get.
            </p>
          )}
        </div>

        {!isDoubleBooked && <InlineError message={createWorkOrder.error?.message} />}

        <DialogFooter className={cn('gap-2')}>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={!canSave}>
            {createWorkOrder.isPending
              ? 'Saving…'
              : scheduling
                ? 'Schedule it'
                : 'Save as draft'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default WorkOrderDialog;
