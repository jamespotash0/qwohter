/**
 * Crew Tab: the dealer's own installers, one row per person.
 *
 * Rows live in `crews`. One with size > 1 is a group from before this was per
 * person; it keeps its size and lead until someone replaces it.
 *
 * `person_cost` is one person's burdened cost (wages, truck, insurance,
 * overhead) per `cost_unit`. The older `hourly_cost` could mean a person or the
 * whole crew, so it is shown for confirming and never converted.
 *
 * Members deactivate rather than delete: past jobs still refer to them.
 */

import { useState } from 'react';
import { Plus, Users, PencilSimple } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatCurrency } from '@/lib/pricing';
import { useCrews, useCreateCrew, useUpdateCrew, type Crew } from '@/hooks/queries/useWorkOrders';
import { cn } from '@/lib/utils';

const CREW_TYPES = ['Install', 'Delivery', 'Service', 'Mixed'] as const;

/** An old cost nobody has restated per person yet. */
const needsConfirming = (crew: Crew) => crew.person_cost === null && crew.hourly_cost !== null;

interface CrewsTabProps {
  organizationId?: string;
}

interface FormState {
  name: string;
  crew_type: string;
  person_cost: string;
  cost_unit: string;
  lead_phone: string;
}

const EMPTY: FormState = {
  name: '',
  crew_type: 'Install',
  person_cost: '',
  cost_unit: 'day',
  lead_phone: '',
};

export function CrewsTab({ organizationId }: CrewsTabProps) {
  const { data: crews = [], isLoading } = useCrews(organizationId, true);
  const createCrew = useCreateCrew();
  const updateCrew = useUpdateCrew();

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Crew | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const startCreate = () => {
    setEditing(null);
    setForm(EMPTY);
    setOpen(true);
  };

  const startEdit = (crew: Crew) => {
    setEditing(crew);
    setForm({
      name: crew.name,
      crew_type: crew.crew_type ?? 'Install',
      person_cost: crew.person_cost === null ? '' : String(crew.person_cost),
      // The old cost was hourly, so confirming it starts there.
      cost_unit: needsConfirming(crew) ? 'hour' : crew.cost_unit,
      lead_phone: crew.lead_phone ?? '',
    });
    setOpen(true);
  };

  const cost = form.person_cost.trim() === '' ? null : Number(form.person_cost);
  const canSave =
    !!organizationId &&
    form.name.trim().length > 0 &&
    (cost === null || (Number.isFinite(cost) && cost >= 0)) &&
    !createCrew.isPending &&
    !updateCrew.isPending;

  const handleSave = async () => {
    if (!organizationId) return;
    const payload = {
      name: form.name.trim(),
      crew_type: form.crew_type as Crew['crew_type'],
      person_cost: cost,
      cost_unit: form.cost_unit,
      // Entering the cost per person replaces the old one.
      ...(cost !== null && { hourly_cost: null }),
      lead_phone: form.lead_phone.trim() || null,
    };
    try {
      if (editing) {
        await updateCrew.mutateAsync({ crewId: editing.id, patch: payload });
      } else {
        await createCrew.mutateAsync({ organization_id: organizationId, size: 1, ...payload });
      }
      setOpen(false);
    } catch {
      // Surfaced as a toast by the mutation hook.
    }
  };

  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white">Crew</h2>
          {crews.length > 0 && (
            <Button size="sm" onClick={startCreate} disabled={!organizationId}>
              <Plus className="w-4 h-4 mr-1.5" />
              Add crew member
            </Button>
          )}
        </div>
        <div className="h-px bg-gray-200 dark:bg-gray-700 mb-4"></div>
      </div>

      {isLoading ? (
        <div className="h-24 rounded-xl bg-gray-100 dark:bg-gray-800 animate-pulse" />
      ) : crews.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 dark:border-gray-700 py-12 text-center">
          <Users className="mx-auto h-6 w-6 text-gray-400" />
          <p className="mt-2 text-sm font-medium text-gray-900 dark:text-gray-100">
            No crew members yet
          </p>
          <p className="mt-1 text-sm text-gray-500">
            Add the people who do your installs and what each one costs.
          </p>
          <Button size="sm" className="mt-4" onClick={startCreate} disabled={!organizationId}>
            <Plus className="w-4 h-4 mr-1.5" />
            Add crew member
          </Button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="bg-gray-50 dark:bg-gray-800/50 text-left text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-3 py-2.5">Name</th>
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5 text-right">Cost</th>
                <th className="px-3 py-2.5">Phone</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {crews.map(crew => (
                <tr
                  key={crew.id}
                  className={cn(
                    'border-t border-gray-100 dark:border-gray-700/50',
                    crew.is_active === false && 'opacity-50'
                  )}
                >
                  <td className="px-3 py-2.5 font-medium text-gray-900 dark:text-gray-100">
                    {crew.name}
                    {crew.size > 1 && (
                      <span className="ml-2 text-xs font-normal text-gray-500">
                        Group of {crew.size}
                      </span>
                    )}
                    {crew.is_active === false && (
                      <span className="ml-2 text-xs font-normal text-gray-500">
                        Inactive
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-gray-600 dark:text-gray-300">
                    {crew.crew_type}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-gray-600 dark:text-gray-300">
                    {crew.person_cost !== null ? (
                      `${formatCurrency(Number(crew.person_cost))} / ${crew.cost_unit}`
                    ) : needsConfirming(crew) ? (
                      <button
                        type="button"
                        onClick={() => startEdit(crew)}
                        className="text-amber-700 underline underline-offset-2 dark:text-amber-400"
                      >
                        Confirm {formatCurrency(Number(crew.hourly_cost))} / hour
                      </button>
                    ) : (
                      // Not "$0.00": an unset cost should look unset.
                      <span className="text-amber-600 dark:text-amber-400">Not set</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-gray-600 dark:text-gray-300">
                    {crew.lead_phone ?? '—'}
                  </td>
                  <td className="px-2 py-2.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0"
                      onClick={() => startEdit(crew)}
                      aria-label={`Edit ${crew.name}`}
                    >
                      <PencilSimple className="w-4 h-4 text-gray-500" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing.name}` : 'Add a crew member'}</DialogTitle>
          </DialogHeader>

          <div className="grid gap-5 py-2">
            <div className="grid grid-cols-2 gap-5">
              <div className="space-y-2">
                <Label htmlFor="crew-name" className="text-sm">Name</Label>
                <Input
                  id="crew-name"
                  value={form.name}
                  onChange={e => set('name', e.target.value)}
                  placeholder="e.g. Marcus Bell"
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <Label className="text-sm">Type</Label>
                <Select
                  value={form.crew_type}
                  onValueChange={v => set('crew_type', v)}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CREW_TYPES.map(t => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-5">
              <div className="space-y-2">
                <Label htmlFor="crew-cost" className="text-sm">Cost</Label>
                <div className="flex gap-2">
                  <Input
                    id="crew-cost"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.person_cost}
                    onChange={e => set('person_cost', e.target.value)}
                    placeholder={form.cost_unit === 'day' ? 'e.g. 384' : 'e.g. 48'}
                    aria-describedby={editing && needsConfirming(editing) ? 'crew-cost-help' : undefined}
                  />
                  <Select value={form.cost_unit} onValueChange={v => set('cost_unit', v)}>
                    <SelectTrigger className="w-32 shrink-0" aria-label="Cost unit">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="day">Per day</SelectItem>
                      <SelectItem value="hour">Per hour</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {editing && needsConfirming(editing) && (
                  <p id="crew-cost-help" className="text-sm text-gray-500">
                    Was {formatCurrency(Number(editing.hourly_cost))} per hour. Enter the cost for one person, not the whole crew.
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="crew-phone" className="text-sm">Phone</Label>
                <Input
                  id="crew-phone"
                  type="tel"
                  value={form.lead_phone}
                  onChange={e => set('lead_phone', e.target.value)}
                  placeholder="(813) 555-0142"
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={!canSave}>
              {createCrew.isPending || updateCrew.isPending
                ? 'Saving…'
                : editing
                  ? 'Save changes'
                  : 'Add crew member'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default CrewsTab;
