import { describe, expect, it } from 'vitest';
import type { Contact } from '@/lib/types/contacts';
import { contactFilterOptions, matchesContactFilters, NO_CONTACT_FILTERS } from '@/lib/utils/contactFilters';

const c = (contact_type: string, company_name?: string) => ({ contact_type, company_name }) as Contact;
const rows = [c('Lead', 'Acme'), c('Customer', 'acme '), c('Customer', 'Birch'), c('Estimator')];
const count = (types: string[], companies: string[]) =>
  rows.filter(r => matchesContactFilters(r, { types, companies })).length;

describe('contact filters', () => {
  it('matches any value in a group and every group', () => {
    expect(count([], [])).toBe(4);
    expect(count(['Lead', 'Customer'], [])).toBe(3);
    expect(count([], ['acme'])).toBe(2);
    expect(count(['Customer'], ['acme'])).toBe(1);
  });

  it('offers types in use, custom last, and each company once', () => {
    const o = contactFilterOptions(rows, NO_CONTACT_FILTERS);
    expect(o.types.map(t => t.value)).toEqual(['Customer', 'Lead', 'Estimator']);
    expect(o.companies.map(x => x.value)).toEqual(['acme', 'birch']);
  });

  it('keeps a selected option no contact has any more', () => {
    const o = contactFilterOptions([], { types: ['Lead'], companies: ['acme'] });
    expect([o.types[0]?.value, o.companies[0]?.value]).toEqual(['Lead', 'acme']);
  });
});
