// Dev-only: real list components with fake data, so UI can be checked without signing in.
import { useState } from 'react';
import { ContactsTable } from '@/components/features/contacts/ContactsTable';
import type { Contact } from '@/lib/types/contacts';

const now = new Date().toISOString();
const SAMPLE: Contact[] = [
  { id: '1', organization_id: 'o', full_name: 'Dana Reyes', emails: ['dana@acme.com'], company_name: 'Acme Build', contact_type: 'Customer', is_in_organization: false, created_by: 'u', created_at: now, updated_at: now },
  { id: '2', organization_id: 'o', full_name: 'Sam Ortiz', emails: ['sam@northwall.com'], company_name: 'Northwall', contact_type: 'Architect', is_in_organization: false, created_by: 'u', created_at: now, updated_at: now },
];

export default function UiPreview() {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const noop = () => {};
  const props = { onEdit: noop, onDelete: noop, onAddContact: noop, searchQuery: search, onSearchChange: setSearch, filterType: filter, onFilterChange: setFilter };

  return (
    <div className="min-h-screen bg-[var(--content-bg)] p-8 space-y-8">
      <section id="filled"><ContactsTable contacts={SAMPLE} {...props} /></section>
      <section id="empty"><ContactsTable contacts={[]} {...props} /></section>
    </div>
  );
}
