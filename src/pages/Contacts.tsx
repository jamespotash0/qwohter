// Contacts: people and companies (billing accounts) in one place, CRM-style.

import { useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { PageContent } from '@/components/common/layout';
import { ContactsTable } from '@/components/features/contacts/ContactsTable';
import { ContactDialog } from '@/components/features/contacts/ContactDialog';
import { CompaniesPanel } from '@/components/features/companies/CompaniesPanel';
import { cn } from '@/lib/utils';
import { useContacts, useDeleteContact, useBulkDeleteContacts } from '@/hooks/useContacts';
import { useCurrentOrganization } from '@/hooks/queries';
import { useUser } from '@/auth';
import type { Contact } from '@/lib/types/contacts';
import { matchesContactFilters, NO_CONTACT_FILTERS } from '@/lib/utils/contactFilters';

export default function ContactsPage() {
  const user = useUser();
  const { organization } = useCurrentOrganization(user?.id);
  const { data: contacts = [], isLoading } = useContacts(organization?.id);
  const deleteContact = useDeleteContact(organization?.id || '');
  const bulkDeleteContacts = useBulkDeleteContacts(organization?.id || '');

  // ?type=company opens the Companies tab (old /companies links land here).
  const [searchParams, setSearchParams] = useSearchParams();
  const kind = searchParams.get('type') === 'company' ? 'company' : 'person';
  const setKind = (next: 'person' | 'company') =>
    setSearchParams(next === 'company' ? { type: 'company' } : {}, { replace: true });

  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState(NO_CONTACT_FILTERS);

  const [showContactDialog, setShowContactDialog] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | undefined>(undefined);
  // Set when "Add person" starts from a company's row, so the new contact arrives linked.
  const [newForCompany, setNewForCompany] = useState<{ id: string; name: string } | undefined>(undefined);
  const [deletingContactId, setDeletingContactId] = useState<string | null>(null);
  const [bulkDeleteIds, setBulkDeleteIds] = useState<string[]>([]);

  // Filter and search contacts
  const filteredContacts = useMemo(() => {
    return contacts.filter(contact => {
      // Search filter (name, emails, company)
      const matchesSearch = searchQuery === '' ||
        contact.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        contact.emails.some(email => email.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (contact.company_name?.toLowerCase().includes(searchQuery.toLowerCase()) || false);

      return matchesSearch && matchesContactFilters(contact, filters);
    });
  }, [contacts, searchQuery, filters]);

  const handleAddContact = () => {
    setEditingContact(undefined);
    setNewForCompany(undefined);
    setShowContactDialog(true);
  };

  const handleEditContact = (contact: Contact) => {
    setEditingContact(contact);
    setShowContactDialog(true);
  };

  const handleDeleteContact = (contactId: string) => {
    setDeletingContactId(contactId);
  };

  const handleBulkDelete = (contactIds: string[]) => {
    setBulkDeleteIds(contactIds);
  };

  const confirmDelete = async () => {
    if (deletingContactId) {
      await deleteContact.mutateAsync(deletingContactId);
      setDeletingContactId(null);
    }
  };

  const confirmBulkDelete = async () => {
    if (bulkDeleteIds.length > 0) {
      await bulkDeleteContacts.mutateAsync(bulkDeleteIds);
      setBulkDeleteIds([]);
    }
  };

  if (!organization) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p className="text-muted-foreground">Loading...</p>
      </div>
    );
  }

  return (
    <PageContent
      title="Contacts"
      showPageHeader={true}
      headerActions={
        <div className="flex items-center bg-gray-100 dark:bg-gray-800 rounded-lg p-0.5">
          {(['person', 'company'] as const).map(value => (
            <button
              key={value}
              onClick={() => setKind(value)}
              className={cn(
                'px-3 py-1.5 text-sm font-medium rounded-md transition-all',
                kind === value
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              )}
            >
              {value === 'person' ? 'People' : 'Companies'}
            </button>
          ))}
        </div>
      }
    >
      {kind === 'company' ? (
        <CompaniesPanel
          organizationId={organization.id}
          contacts={contacts}
          onOpenContact={handleEditContact}
          onAddPerson={company => {
            setEditingContact(undefined);
            setNewForCompany({ id: company.id, name: company.name });
            setShowContactDialog(true);
          }}
        />
      ) : (
      <ContactsTable
        contacts={filteredContacts}
        allContacts={contacts}
        onEdit={handleEditContact}
        onDelete={handleDeleteContact}
        onBulkDelete={handleBulkDelete}
        onAddContact={handleAddContact}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        filters={filters}
        onFiltersChange={setFilters}
        isLoading={isLoading}
        isDeletingBulk={bulkDeleteContacts.isPending}
      />
      )}

      {/* Contact Dialog */}
      <ContactDialog
        open={showContactDialog}
        onOpenChange={setShowContactDialog}
        organizationId={organization.id}
        contact={editingContact}
        defaultCompany={newForCompany}
        onSuccess={() => { setEditingContact(undefined); setNewForCompany(undefined); }}
      />

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={deletingContactId !== null}
        onOpenChange={(open) => !open && setDeletingContactId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Contact</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this contact? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-red-600 hover:bg-red-700"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Delete Confirmation Dialog */}
      <AlertDialog
        open={bulkDeleteIds.length > 0}
        onOpenChange={(open) => !open && setBulkDeleteIds([])}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {bulkDeleteIds.length} Contact{bulkDeleteIds.length === 1 ? '' : 's'}</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete {bulkDeleteIds.length} selected contact{bulkDeleteIds.length === 1 ? '' : 's'}? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmBulkDelete}
              className="bg-red-600 hover:bg-red-700"
              disabled={bulkDeleteContacts.isPending}
            >
              {bulkDeleteContacts.isPending ? 'Deleting...' : `Delete ${bulkDeleteIds.length} Contact${bulkDeleteIds.length === 1 ? '' : 's'}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContent>
  );
}
