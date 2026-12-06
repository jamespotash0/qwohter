// Filter icon on the People toolbar: opens a searchable list of types and companies to tick.
import { useMemo } from 'react';
import { Check, Filter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { contactFilterOptions, NO_CONTACT_FILTERS, type ContactFilters } from '@/lib/utils/contactFilters';
import type { Contact } from '@/lib/types/contacts';
import { cn } from '@/lib/utils';
import { iconButtonClass } from './tableParts';

interface Props {
  contacts: Contact[]; // unfiltered, so options don't vanish as you pick
  filters: ContactFilters;
  onChange: (filters: ContactFilters) => void;
}

const GROUPS = [
  { key: 'types', heading: 'Type' },
  { key: 'companies', heading: 'Company' },
] as const;

export function ContactsFilter({ contacts, filters, onChange }: Props) {
  const options = useMemo(() => contactFilterOptions(contacts, filters), [contacts, filters]);
  const count = filters.types.length + filters.companies.length;
  const label = count ? `Filter, ${count} applied` : 'Filter';

  const toggle = (key: keyof ContactFilters, value: string) =>
    onChange({
      ...filters,
      [key]: filters[key].includes(value) ? filters[key].filter(v => v !== value) : [...filters[key], value],
    });

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn(iconButtonClass, 'relative')} title="Filter" aria-label={label}>
          <Filter className="h-4 w-4" />
          {count > 0 && (
            <span className="absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-coral px-1 text-xs leading-none text-white tabular-nums">
              {count}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 overflow-hidden p-0">
        <Command className="bg-transparent">
          <CommandInput placeholder="Find a type or company" />
          <CommandList>
            <CommandEmpty>No matches</CommandEmpty>
            {GROUPS.map(({ key, heading }) => options[key].length > 0 && (
              <CommandGroup key={key} heading={heading}>
                {options[key].map(({ value, label: text }) => {
                  const on = filters[key].includes(value);
                  return (
                    // Prefixed: a type and a company can share a name.
                    <CommandItem key={value} value={`${key}:${value}`} keywords={[text]} onSelect={() => toggle(key, value)}>
                      <span
                        aria-hidden
                        className={cn(
                          'mr-2 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border',
                          on ? 'border-[var(--brand-coral)] bg-coral text-white' : 'border-gray-300 dark:border-gray-500',
                        )}
                      >
                        {on && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                      <span className="truncate" title={text}>{text}</span>
                      {on && <span className="sr-only">, selected</span>}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
        {count > 0 && (
          <div className="border-t border-[var(--line)] p-1">
            <Button variant="ghost" size="sm" className="h-8 w-full" onClick={() => onChange(NO_CONTACT_FILTERS)}>
              Clear filters
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
