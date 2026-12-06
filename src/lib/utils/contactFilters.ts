// Type and company filters for the People table. Any match within a group, every group must match.
import { CONTACT_TYPES, type Contact } from '@/lib/types/contacts';

export interface ContactFilters {
  types: string[];
  companies: string[]; // companyKey values
}

export const NO_CONTACT_FILTERS: ContactFilters = { types: [], companies: [] };

// Typed names vary in case and spacing; "Acme" and "acme " are one company.
const companyKey = (name?: string | null) => (name ?? '').trim().toLowerCase();

export const matchesContactFilters = (c: Contact, { types, companies }: ContactFilters) =>
  (types.length === 0 || types.includes(c.contact_type ?? '')) &&
  (companies.length === 0 || companies.includes(companyKey(c.company_name)));

/** Only what some contact has, plus anything still selected so it can be unticked. */
export function contactFilterOptions(contacts: Contact[], selected: ContactFilters) {
  const inUse = new Set<string>([...contacts.map(c => c.contact_type ?? ''), ...selected.types].filter(Boolean));
  const standard: string[] = CONTACT_TYPES.filter(t => inUse.has(t));
  const custom = [...inUse].filter(t => !standard.includes(t)).sort((a, b) => a.localeCompare(b));

  const companies = new Map(selected.companies.map(key => [key, key]));
  for (const c of contacts) {
    const key = companyKey(c.company_name);
    if (key) companies.set(key, (c.company_name ?? '').trim());
  }
  return {
    types: [...standard, ...custom].map(t => ({ value: t, label: t })),
    companies: [...companies].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)),
  };
}
