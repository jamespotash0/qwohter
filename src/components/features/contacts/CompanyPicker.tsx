/** A contact's company: type a name, pick a match to link it, or save a new name and the company is created. */

import { useState } from 'react';
import { Buildings, Check } from '@phosphor-icons/react';
import { Input } from '@/components/ui/input';
import { useCompanies, useCreateCompany } from '@/hooks/queries/useCompanies';
import { cn } from '@/lib/utils';

export interface CompanyLink { id: string | null; name: string }

interface Props {
  organizationId: string;
  value: CompanyLink;
  onChange: (next: CompanyLink) => void;
  id?: string;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function CompanyPicker({ organizationId, value, onChange, id }: Props) {
  const [open, setOpen] = useState(false);
  const { data: companies = [] } = useCompanies(organizationId, true);
  const typed = value.name.trim();
  const matches = (typed ? companies.filter(c => c.name.toLowerCase().includes(typed.toLowerCase())) : companies).slice(0, 8);
  const isNew = !!typed && !value.id && !companies.some(c => same(c.name, typed));

  return (
    <div className="relative">
      <div className="relative">
      <Buildings className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--content-muted-text)]" aria-hidden />
      <Input
        id={id}
        role="combobox"
        aria-expanded={open && matches.length > 0}
        aria-autocomplete="list"
        autoComplete="off"
        value={value.name}
        onFocus={() => setOpen(true)}
        // Delay so a click on a suggestion lands before the list closes.
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={e => {
          // An exact name match links straight away, so retyping a known company doesn't create a twin.
          const hit = companies.find(c => same(c.name, e.target.value));
          onChange({ id: hit?.id ?? null, name: e.target.value });
          setOpen(true);
        }}
        placeholder="Hartwell Construction"
        className="pl-9"
      />
      </div>
      {isNew && <p className="mt-1 text-xs text-[var(--content-muted-text)]">New company. It's added to Companies when you save.</p>}
      {open && matches.length > 0 && (
        <ul
          role="listbox"
          className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-[var(--radius-menu,6px)] border border-[var(--line)] bg-white p-1 shadow-[var(--menu-shadow,0_12px_32px_-12px_rgba(42,40,40,0.22))] dark:bg-gray-900"
        >
          {matches.map(c => (
            <li key={c.id}>
              <button
                type="button"
                role="option"
                aria-selected={value.id === c.id}
                onMouseDown={e => e.preventDefault()}
                onClick={() => { onChange({ id: c.id, name: c.name }); setOpen(false); }}
                className={cn(
                  'flex w-full items-center gap-2 rounded-[var(--radius-menu-item,4px)] px-2 py-2 text-left text-sm text-[var(--content-header-text)] hover:bg-[var(--accent-cream)] focus-visible:bg-[var(--accent-cream)] focus-visible:outline-none',
                  value.id === c.id && 'font-medium'
                )}
              >
                <span className="flex-1 truncate">{c.name}</span>
                {value.id === c.id && <Check className="h-4 w-4 text-[var(--brand-coral-ink)]" weight="bold" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** For saving: the company id a typed name links to, creating the company when none has that name. */
export function useResolveCompany(organizationId: string) {
  const { data: companies = [] } = useCompanies(organizationId, true);
  const create = useCreateCompany();
  return async (link: CompanyLink): Promise<CompanyLink> => {
    const name = link.name.trim();
    if (!name) return { id: null, name: '' };
    if (link.id) return { id: link.id, name };
    const hit = companies.find(c => same(c.name, name));
    if (hit) return { id: hit.id, name: hit.name };
    const made = await create.mutateAsync({ organization_id: organizationId, name });
    return { id: made.id, name: made.name };
  };
}
