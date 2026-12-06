/**
 * Company dialog
 *
 * Create or edit a customer. This is the front door that was missing: the
 * bill-to picker on a new order read from a table nothing wrote to, so on a
 * fresh organization it was empty and there was nowhere to go and fix that.
 *
 * Only the name is required. Everything else has a sensible default or can be
 * filled in later — somebody halfway through raising an order should not have
 * to go and find a postal code before they can carry on.
 *
 * Shipping defaults to the billing address because for most customers they are
 * the same, and re-typing an address is how the two drift apart. Unticking it
 * keeps whatever was already stored rather than blanking the fields, so an
 * accidental tick is not destructive.
 */

import { useEffect, useState } from 'react';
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
import { Checkbox } from '@/components/ui/checkbox';
import MapboxInput from '@/components/common/inputs/MapboxInput';
import { addressFromMapbox, EMPTY_ADDRESS, formatAddress, parseAddress, type AddressParts as AddressFields } from '@/lib/address';
import { useCreateCompany, useUpdateCompany } from '@/hooks/queries/useCompanies';
import { InlineError } from '@/components/common/InlineError';
import type { Company } from '@/services/companiesService';

interface CompanyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  /** Absent means create. */
  company?: Company | null;
  /** Handed the saved company, so a caller mid-order can select it straight away. */
  onSaved?: (company: Company) => void;
}

export function CompanyDialog({
  open,
  onOpenChange,
  organizationId,
  company = null,
  onSaved,
}: CompanyDialogProps) {
  const isEdit = !!company;
  const createCompany = useCreateCompany();
  const updateCompany = useUpdateCompany();

  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [billing, setBilling] = useState<AddressFields>(EMPTY_ADDRESS);
  const [shipping, setShipping] = useState<AddressFields>(EMPTY_ADDRESS);
  // Each address is edited as one line; its parts are what gets saved.
  const [billingText, setBillingText] = useState('');
  const [shippingText, setShippingText] = useState('');
  const [shipSameAsBill, setShipSameAsBill] = useState(true);
  const [taxExempt, setTaxExempt] = useState(false);
  const [notes, setNotes] = useState('');

  // Reloaded whenever the dialog opens so a second edit never shows the first
  // one's values.
  useEffect(() => {
    if (!open) return;
    createCompany.reset();
    updateCompany.reset();
    setName(company?.name ?? '');
    setLegalName(company?.legal_name ?? '');
    setPhone(company?.phone ?? '');
    setWebsite(company?.website ?? '');
    const bill = {
      line1: company?.billing_address_line1 ?? '',
      line2: company?.billing_address_line2 ?? '',
      city: company?.billing_city ?? '',
      state: company?.billing_state ?? '',
      postalCode: company?.billing_postal_code ?? '',
    };
    const ship = {
      line1: company?.shipping_address_line1 ?? '',
      line2: company?.shipping_address_line2 ?? '',
      city: company?.shipping_city ?? '',
      state: company?.shipping_state ?? '',
      postalCode: company?.shipping_postal_code ?? '',
    };
    setBilling(bill);
    setShipping(ship);
    // Suite lives in its own field, so the one-line text leaves it out.
    setBillingText(formatAddress({ ...bill, line2: '' }));
    setShippingText(formatAddress({ ...ship, line2: '' }));
    // A new company starts linked; an existing one is judged on whether the two
    // addresses actually match today.
    setShipSameAsBill(
      !company ||
        (company.shipping_address_line1 ?? '') === (company.billing_address_line1 ?? '')
    );
    setTaxExempt(company?.tax_exempt ?? false);
    setNotes(company?.notes ?? '');
  }, [open, company]);

  const trimmedName = name.trim();
  const isSaving = createCompany.isPending || updateCompany.isPending;
  const canSave = trimmedName.length > 0 && !isSaving;

  const handleSave = async () => {
    if (!canSave) return;
    const shipFrom = shipSameAsBill ? billing : shipping;

    const payload = {
      organization_id: organizationId,
      name: trimmedName,
      legal_name: legalName.trim() || null,
      phone: phone.trim() || null,
      website: website.trim() || null,
      billing_address_line1: billing.line1.trim() || null,
      billing_address_line2: billing.line2.trim() || null,
      billing_city: billing.city.trim() || null,
      billing_state: billing.state.trim() || null,
      billing_postal_code: billing.postalCode.trim() || null,
      shipping_address_line1: shipFrom.line1.trim() || null,
      shipping_address_line2: shipFrom.line2.trim() || null,
      shipping_city: shipFrom.city.trim() || null,
      shipping_state: shipFrom.state.trim() || null,
      shipping_postal_code: shipFrom.postalCode.trim() || null,
      tax_exempt: taxExempt,
      notes: notes.trim() || null,
    };

    let saved;
    try {
      saved = isEdit
        ? await updateCompany.mutateAsync({ companyId: company!.id, patch: payload })
        : await createCompany.mutateAsync(payload);
    } catch {
      return; // Shown inline from the mutation's error.
    }

    onSaved?.(saved);
    onOpenChange(false);
  };

  // Typing is read back into parts as you go; picking a suggestion fills them exactly. Suite is typed
  // separately because Mapbox drops unit numbers, so both paths keep whatever is in it.
  const addressField = (
    text: string,
    setText: (t: string) => void,
    parts: AddressFields,
    setParts: (p: AddressFields) => void,
    id: string
  ) => (
    <div className="grid gap-2 sm:grid-cols-3">
      <div className="sm:col-span-2">
        <MapboxInput
          label=""
          id={id}
          value={text}
          onChange={t => { setText(t); setParts({ ...parseAddress(t), line2: parts.line2 }); }}
          onPick={f => setParts({ ...addressFromMapbox(f), line2: parts.line2 })}
          placeholder="Start typing an address…"
          className="w-full"
        />
      </div>
      <Input
        id={`${id}-suite`}
        aria-label="Suite, unit or floor"
        value={parts.line2}
        onChange={e => setParts({ ...parts, line2: e.target.value })}
        placeholder="Suite 300, Floor 4"
      />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit company' : 'New company'}</DialogTitle>
          <DialogDescription>
            Who gets billed, and where product ships. Only the name is required —
            the rest can wait.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="co-name">Name</Label>
              <Input
                id="co-name"
                value={name}
                autoFocus
                onChange={e => setName(e.target.value)}
                placeholder="Hartwell Construction"
              />
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="co-legal">Legal name</Label>
              <Input
                id="co-legal"
                value={legalName}
                onChange={e => setLegalName(e.target.value)}
                placeholder="Hartwell Construction LLC"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="co-phone">Phone</Label>
              <Input
                id="co-phone"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                placeholder="(813) 555-0142"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="co-web">Website</Label>
              <Input
                id="co-web"
                value={website}
                onChange={e => setWebsite(e.target.value)}
                placeholder="hartwellconstruction.com"
              />
            </div>
          </div>

          <div className="space-y-3">
            <Label htmlFor="co-bill">Billing Address</Label>
            {addressField(billingText, setBillingText, billing, setBilling, 'co-bill')}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="co-ship">Shipping Address</Label>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                <Checkbox
                  checked={shipSameAsBill}
                  onCheckedChange={checked => setShipSameAsBill(checked === true)}
                />
                Same as billing
              </label>
            </div>
            {shipSameAsBill ? (
              <p className="rounded-lg border border-dashed border-gray-300 p-3 text-sm text-gray-500 dark:border-gray-700">
                Product ships to the billing address. Individual orders can still
                override it.
              </p>
            ) : (
              addressField(shippingText, setShippingText, shipping, setShipping, 'co-ship')
            )}
          </div>

          <div>
            <div>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                <Checkbox
                  checked={taxExempt}
                  onCheckedChange={checked => setTaxExempt(checked === true)}
                />
                Tax exempt
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="co-notes">Notes</Label>
            <Textarea
              id="co-notes"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              rows={2}
              placeholder="Dock hours, who signs off, anything the next person needs"
            />
          </div>
        </div>

        <InlineError message={(isEdit ? updateCompany : createCompany).error?.message} />

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={!canSave}>
            {isSaving ? 'Saving…' : isEdit ? 'Save changes' : 'Create company'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
