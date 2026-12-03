/**
 * ContactsTable Component
 *
 * Data table for displaying and managing contacts with sorting, filtering,
 * bulk selection, export, and actions - styled like EnhancedProposalsTable
 */

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ListEmptyState } from '@/components/common/ListEmptyState';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { HeadCell, CellText, SearchBox, TableToolbar, TableFooter, mutedDash, tableCardClass, tableCardStyle, theadClass, tbodyClass, trClass, tdClass, iconButtonClass, primaryButtonClass } from './tableParts';
import { Contact, CONTACT_TYPES } from '@/lib/types/contacts';
import { formatPhoneNumber } from '@/lib/utils/contactUtils';
import {
  Download,
  Filter,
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
  onEdit: (contact: Contact) => void;
  onDelete: (contactId: string) => void;
  onBulkDelete?: (contactIds: string[]) => void;
  onAddContact?: () => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  filterType: string;
  onFilterChange: (type: string) => void;
  isLoading?: boolean;
  isDeletingBulk?: boolean;
}

export const ContactsTable = ({
  contacts,
  onEdit,
  onDelete,
  onBulkDelete,
  onAddContact,
  searchQuery,
  onSearchChange,
  filterType,
  onFilterChange,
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
    if (contactsList.length === 0) return;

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

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(cell => `"${(cell || '').replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${filename}_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  // Handle bulk delete
  const handleBulkDelete = () => {
    if (onBulkDelete && selectedContacts.size > 0) {
      onBulkDelete(Array.from(selectedContacts));
      clearSelection();
    }
  };

  // Helper to get badge color based on contact type
  const getContactTypeColor = (type: string): string => {
    const colorMap: Record<string, string> = {
      'Lead': 'bg-blue-100 text-black border-blue-300',
      'Customer': 'bg-green-100 text-black border-green-300',
      'Vendor': 'bg-purple-100 text-black border-purple-300',
      'Partner': 'bg-orange-100 text-black border-orange-300',
      'Contractor': 'bg-cyan-100 text-black border-cyan-300',
      'Architect': 'bg-pink-100 text-black border-pink-300',
      'Designer': 'bg-rose-100 text-black border-rose-300',
      'Supplier': 'bg-indigo-100 text-black border-indigo-300',
      'Consultant': 'bg-yellow-100 text-black border-yellow-300',
      'Other': 'bg-gray-100 text-black border-gray-300',
    };
    return colorMap[type] || 'bg-gray-100 text-black border-gray-300';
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
        <span className="truncate text-[13.5px]" title={values[0]}>{values[0]}</span>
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
                  <div key={idx} className="text-[13.5px]">{value}</div>
                ))}
              </div>
            </HoverCardContent>
          </HoverCard>
        )}
      </div>
    );
  };

  const hasActiveFilters = searchQuery !== '' || filterType !== 'all';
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
  const changeFilter = (t: string) => {
    onFilterChange(t);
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
          <>
            <span className="text-[13.5px] font-medium text-[var(--content-header-text)] whitespace-nowrap">
              {selectedContacts.size} selected
            </span>
            <Button variant="ghost" size="sm" onClick={clearSelection} className="h-9 px-2 text-xs">
              <X className="w-3 h-3 mr-1" />
              Clear
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportSelected} className={iconButtonClass} title="Export selected">
              <Download className="w-4 h-4" />
            </Button>
            {onBulkDelete && (
              <Button variant="destructive" size="sm" onClick={handleBulkDelete} disabled={isDeletingBulk} className="h-9">
                <Trash2 className="w-4 h-4 mr-2" />
                {isDeletingBulk ? 'Deleting...' : 'Delete'}
              </Button>
            )}
          </>
        ) : (
          <>
            <Select value={filterType} onValueChange={changeFilter}>
              <SelectTrigger className="w-[150px] h-9 text-[13.5px]">
                <Filter className="w-4 h-4 mr-2 text-gray-400" />
                <SelectValue placeholder="Filter by type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                {CONTACT_TYPES.map(type => (
                  <SelectItem key={type} value={type}>{type}</SelectItem>
                ))}
              </SelectContent>
            </Select>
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
          <p className="text-[13.5px] text-[var(--content-muted-text)]">Loading contacts...</p>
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
                changeFilter('all');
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
                    <div className="flex items-center justify-center">
                      <input
                        type="checkbox"
                        checked={isAllSelected}
                        onChange={e => handleSelectAll(e.target.checked)}
                        aria-label="Select all contacts"
                        className="rounded border-[var(--line)] accent-[var(--brand-coral)] cursor-pointer"
                      />
                    </div>
                  </th>
                  <HeadCell sortDir={dirFor('full_name')} onSort={() => handleSort('full_name')}>Name</HeadCell>
                  <HeadCell width="22%">Email</HeadCell>
                  <HeadCell width="15%">Phone</HeadCell>
                  <HeadCell width="16%" sortDir={dirFor('company_name')} onSort={() => handleSort('company_name')}>Company</HeadCell>
                  <HeadCell width={120} sortDir={dirFor('contact_type')} onSort={() => handleSort('contact_type')}>Type</HeadCell>
                  <th className="w-12 px-2 py-1 h-10" />
                </tr>
              </thead>
              <tbody className={tbodyClass}>
                {pageContacts.map(contact => (
                  <tr key={contact.id} className={`${trClass} ${selectedContacts.has(contact.id) ? 'bg-[var(--content-table-row-hover)]' : ''}`}>
                    <td className="px-1 py-1.5">
                      <div className="flex items-center justify-center">
                        <input
                          type="checkbox"
                          checked={selectedContacts.has(contact.id)}
                          onChange={e => handleSelectContact(contact.id, e.target.checked)}
                          onClick={e => e.stopPropagation()}
                          aria-label={`Select ${contact.full_name}`}
                          className="rounded border-[var(--line)] accent-[var(--brand-coral)] cursor-pointer"
                        />
                      </div>
                    </td>
                    <td className={tdClass}>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate font-medium" title={contact.full_name}>{contact.full_name}</span>
                        {contact.is_in_organization && <UserCheck className="w-3 h-3 shrink-0 text-muted-foreground" />}
                      </div>
                    </td>
                    <td className={tdClass}>{displayArrayField(contact.emails)}</td>
                    <td className={`${tdClass} tabular-nums`}>
                      {displayArrayField(contact.phones?.map(p => formatPhoneNumber(p)))}
                    </td>
                    <td className={tdClass}>
                      {contact.company_name ? <CellText primary={contact.company_name} /> : mutedDash}
                    </td>
                    <td className={tdClass}>
                      {contact.contact_type ? (
                        <Badge variant="outline" className={`${getContactTypeColor(contact.contact_type)} text-xs px-1.5 py-0`}>
                          {contact.contact_type}
                        </Badge>
                      ) : (
                        mutedDash
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button className="h-8 w-8 p-0 flex items-center justify-center text-gray-400 hover:text-gray-600 transition-colors" aria-label="Contact actions">
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="bg-white dark:bg-gray-800 border shadow-lg z-50">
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
            onPage={setPage}
            onPageSize={n => {
              setPageSize(n);
              setPage(0);
            }}
          />
        </>
      )}
    </div>
  );
};
