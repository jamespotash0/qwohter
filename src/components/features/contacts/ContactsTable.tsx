/**
 * ContactsTable Component
 *
 * Data table for displaying and managing contacts with sorting, filtering,
 * bulk selection, export, and actions - styled like EnhancedProposalsTable
 */

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ListEmptyState } from '@/components/common/ListEmptyState';
import { StatusChip } from '@/components/common/backoffice';
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from '@/components/ui/hover-card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { HeadCell, CellText, SearchBox, TableToolbar, TableFooter, RowCheckbox, BulkBar, downloadCsv, mutedDash, typeTone, tableCardClass, tableCardStyle, theadClass, tbodyClass, trClass, tdClass, iconButtonClass, primaryButtonClass } from './tableParts';
import { ContactsFilter } from './ContactsFilter';
import type { Contact } from '@/lib/types/contacts';
import { NO_CONTACT_FILTERS, type ContactFilters } from '@/lib/utils/contactFilters';
import { formatPhoneNumber } from '@/lib/utils/contactUtils';
import {
  Download,
  MoreHorizontal,
  Pencil,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

interface ContactsTableProps {
  contacts: Contact[];
  allContacts: Contact[]; // before search and filters
  onEdit: (contact: Contact) => void;
  onDelete: (contactId: string) => void;
  onBulkDelete?: (contactIds: string[]) => void;
  onAddContact?: () => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  filters: ContactFilters;
  onFiltersChange: (filters: ContactFilters) => void;
  isLoading?: boolean;
  isDeletingBulk?: boolean;
}

export const ContactsTable = ({
  contacts,
  allContacts,
  onEdit,
  onDelete,
  onBulkDelete,
  onAddContact,
  searchQuery,
  onSearchChange,
  filters,
  onFiltersChange,
  isLoading = false,
  isDeletingBulk = false,
}: ContactsTableProps) => {
  const [sortField, setSortField] = useState<keyof Contact>('full_name');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [selectedContacts, setSelectedContacts] = useState<Set<string>>(new Set());

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedContacts(new Set(pageContacts.map(c => c.id)));
    } else {
      setSelectedContacts(new Set());
    }
  };

  const handleSelectContact = (contactId: string, checked: boolean) => {
    const newSelected = new Set(selectedContacts);
    if (checked) {
      newSelected.add(contactId);
    } else {
      newSelected.delete(contactId);
    }
    setSelectedContacts(newSelected);
  };

  const clearSelection = () => {
    setSelectedContacts(new Set());
  };

  const handleSort = (field: keyof Contact) => {
    setPage(0);
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  // Export selected contacts as CSV
  const handleExportSelected = () => {
    const selectedContactsList = contacts.filter(c => selectedContacts.has(c.id));
    exportContactsToCSV(selectedContactsList, 'contacts_selected');
  };

  // Export all contacts as CSV
  const handleExportAll = () => {
    exportContactsToCSV(contacts, 'contacts_all');
  };

  const exportContactsToCSV = (contactsList: Contact[], filename: string) => {
    const headers = ['Name', 'Email', 'Phone', 'Company', 'Type', 'Address', 'Notes'];
    const rows = contactsList.map(contact => [
      contact.full_name || '',
      (contact.emails || []).join('; '),
      (contact.phones || []).map(p => formatPhoneNumber(p)).join('; '),
      contact.company_name || '',
      contact.contact_type || '',
      (contact.addresses || []).join('; '),
      contact.notes || '',
    ]);

    downloadCsv(filename, headers, rows);
  };

  // Handle bulk delete
  const handleBulkDelete = () => {
    if (onBulkDelete && selectedContacts.size > 0) {
      onBulkDelete(Array.from(selectedContacts));
      clearSelection();
    }
  };

  const sortedContacts = [...contacts].sort((a, b) => {
    const aValue = a[sortField] || '';
    const bValue = b[sortField] || '';

    if (sortDirection === 'asc') {
      return aValue > bValue ? 1 : -1;
    } else {
      return aValue < bValue ? 1 : -1;
    }
  });

  // First value plus a "+N" hover for the rest; truncates with a tooltip.
  const displayArrayField = (values: string[] | undefined) => {
    if (!values || values.length === 0) return mutedDash;
    const extra = values.length - 1;
    return (
      <div className="flex items-center gap-1 min-w-0">
        <span className="truncate text-sm" title={values[0]}>{values[0]}</span>
        {extra > 0 && (
          <HoverCard openDelay={200}>
            <HoverCardTrigger asChild>
              <Button variant="ghost" size="sm" className="h-5 px-1.5 shrink-0 text-xs text-[var(--content-muted-text)] hover:text-[var(--content-header-text)]">
                +{extra}
              </Button>
            </HoverCardTrigger>
            <HoverCardContent className="w-auto p-3" side="top">
              <div className="space-y-1">
                {values.slice(1).map((value, idx) => (
                  <div key={idx} className="text-sm">{value}</div>
                ))}
              </div>
            </HoverCardContent>
          </HoverCard>
        )}
      </div>
    );
  };

  const hasActiveFilters = searchQuery !== '' || filters.types.length > 0 || filters.companies.length > 0;
  // With nothing to manage, New contact lives in the empty state, not the toolbar.
  const noContacts = !isLoading && contacts.length === 0 && !hasActiveFilters;

  const pages = Math.max(1, Math.ceil(sortedContacts.length / pageSize));
  const safePage = Math.min(page, pages - 1);
  const pageContacts = sortedContacts.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const isAllSelected = pageContacts.length > 0 && pageContacts.every(c => selectedContacts.has(c.id));
  // Search/filter changes hide rows, so drop the selection rather than let hidden ids be deleted.
  const changeSearch = (q: string) => {
    onSearchChange(q);
    clearSelection();
    setPage(0);
  };
  const changeFilters = (next: ContactFilters) => {
    onFiltersChange(next);
    clearSelection();
    setPage(0);
  };
  const dirFor = (field: keyof Contact) => (sortField === field ? sortDirection : null);

  const newContactButton = onAddContact && (
    <Button onClick={onAddContact} size="sm" className={primaryButtonClass}>
      <UserPlus className="w-4 h-4" />
      New contact
    </Button>
  );

  return (
    <div style={tableCardStyle} className={tableCardClass}>
      <TableToolbar>
        <SearchBox value={searchQuery} onChange={changeSearch} placeholder="Search by name, email, or company..." />

        {selectedContacts.size > 0 ? (
          <BulkBar
            count={selectedContacts.size}
            onClear={clearSelection}
            onExport={handleExportSelected}
            onDelete={onBulkDelete ? handleBulkDelete : undefined}
            deleting={isDeletingBulk}
          />
        ) : (
          <>
            <ContactsFilter contacts={allContacts} filters={filters} onChange={changeFilters} />
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportAll}
              disabled={contacts.length === 0}
              className={iconButtonClass}
              title="Export all"
            >
              <Download className="w-4 h-4" />
            </Button>
            {!noContacts && newContactButton}
          </>
        )}
      </TableToolbar>

      {isLoading ? (
        <div className="flex items-center justify-center h-64">
          <p className="text-sm text-[var(--content-muted-text)]">Loading contacts...</p>
        </div>
      ) : contacts.length === 0 ? (
        hasActiveFilters ? (
          <ListEmptyState
            icon={Search}
            title="No results found"
            description="No contacts match your search. Try a different term or filter."
          >
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => {
                changeSearch('');
                changeFilters(NO_CONTACT_FILTERS);
              }}
            >
              <X className="w-4 h-4 mr-2" />
              Clear Filters
            </Button>
          </ListEmptyState>
        ) : (
          <ListEmptyState icon={Users} title="No contacts yet" description="Add your first contact to get started.">
            {newContactButton}
          </ListEmptyState>
        )
      ) : (
        <>
          <div className="overflow-x-hidden overflow-y-auto max-h-[600px]">
            <table className="w-full border-collapse font-table" style={{ fontFamily: 'var(--font-table)', tableLayout: 'fixed' }}>
              <thead className={theadClass}>
                <tr>
                  <th className="w-10 px-1 py-1 h-10">
                    <RowCheckbox checked={isAllSelected} onChange={handleSelectAll} label="Select all contacts" />
                  </th>
                  {/* Even columns; only the short Type column is fixed. */}
                  <HeadCell sortDir={dirFor('full_name')} onSort={() => handleSort('full_name')}>Name</HeadCell>
                  <HeadCell sortDir={dirFor('company_name')} onSort={() => handleSort('company_name')}>Company</HeadCell>
                  <HeadCell>Email</HeadCell>
                  <HeadCell>Phone</HeadCell>
                  <HeadCell width={128} sortDir={dirFor('contact_type')} onSort={() => handleSort('contact_type')}>Type</HeadCell>
                  <th className="w-12 px-2 py-1 h-10" />
                </tr>
              </thead>
              <tbody className={tbodyClass}>
                {pageContacts.map(contact => (
                  <tr key={contact.id} onClick={() => onEdit(contact)} className={`${trClass} cursor-pointer ${selectedContacts.has(contact.id) ? 'bg-[var(--content-table-row-hover)]' : ''}`}>
                    <td className="px-1 py-1.5" onClick={e => e.stopPropagation()}>
                      <RowCheckbox checked={selectedContacts.has(contact.id)} onChange={v => handleSelectContact(contact.id, v)} label={`Select ${contact.full_name}`} />
                    </td>
                    <td className={tdClass}>
                      <div className="flex items-center gap-1.5 min-w-0">
                        {/* The keyboard's way in; the click itself is handled by the row. */}
                        <button type="button" className="truncate rounded-sm text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring" title={contact.full_name}>{contact.full_name}</button>
                        {contact.is_in_organization && <UserCheck className="w-3 h-3 shrink-0 text-muted-foreground" />}
                      </div>
                    </td>
                    <td className={tdClass}>
                      {contact.company_name ? <CellText primary={contact.company_name} /> : mutedDash}
                    </td>
                    <td className={tdClass}>{displayArrayField(contact.emails)}</td>
                    <td className={`${tdClass} tabular-nums`}>
                      {displayArrayField(contact.phones?.map(p => formatPhoneNumber(p)))}
                    </td>
                    <td className={tdClass}>
                      {contact.contact_type ? (
                        <StatusChip tone={typeTone(contact.contact_type)} size="sm">{contact.contact_type}</StatusChip>
                      ) : (
                        mutedDash
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-center" onClick={e => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button className="h-8 w-8 p-0 flex items-center justify-center text-gray-400 hover:text-gray-600 transition-colors" aria-label="Contact actions">
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => onEdit(contact)}>
                            <Pencil className="mr-2 h-4 w-4" />
                            Edit
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => onDelete(contact.id)} className="text-red-600 focus:text-red-600">
                            <Trash2 className="mr-2 h-4 w-4" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TableFooter
            total={sortedContacts.length}
            page={safePage}
            pageSize={pageSize}
            onPage={p => {
              setPage(p);
              clearSelection();
            }}
            onPageSize={n => {
              setPageSize(n);
              setPage(0);
              clearSelection();
            }}
          />
        </>
      )}
    </div>
  );
};
