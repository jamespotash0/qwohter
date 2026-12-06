// Dev-only: real list components with fake data, so UI can be checked without signing in.
import { useState } from 'react';
import { ContactsTable } from '@/components/features/contacts/ContactsTable';
import type { Contact } from '@/lib/types/contacts';
import { matchesContactFilters, NO_CONTACT_FILTERS } from '@/lib/utils/contactFilters';

const now = new Date().toISOString();
const SAMPLE: Contact[] = [
  { id: '1', organization_id: 'o', full_name: 'Dana Reyes', emails: ['dana@acme.com'], company_name: 'Acme Build', contact_type: 'Customer', is_in_organization: false, created_by: 'u', created_at: now, updated_at: now },
  { id: '2', organization_id: 'o', full_name: 'Sam Ortiz', emails: ['sam@northwall.com'], company_name: 'Northwall', contact_type: 'Architect', is_in_organization: false, created_by: 'u', created_at: now, updated_at: now },
];

export default function UiPreview() {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(NO_CONTACT_FILTERS);
  const noop = () => {};
  const props = { onEdit: noop, onDelete: noop, onAddContact: noop, searchQuery: search, onSearchChange: setSearch, filters, onFiltersChange: setFilters };

  return (
    <div className="min-h-screen bg-[var(--content-bg)] p-8 space-y-8">
      <section id="filled"><ContactsTable contacts={SAMPLE.filter(c => matchesContactFilters(c, filters))} allContacts={SAMPLE} {...props} /></section>
      <section id="empty"><ContactsTable contacts={[]} allContacts={[]} {...props} /></section>
    </div>
  );
}
