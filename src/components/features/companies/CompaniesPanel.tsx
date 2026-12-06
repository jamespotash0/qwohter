// Companies tab of Contacts: the firms your contacts work for. Built from the People table's parts so the two match.

import { useMemo, useState } from 'react';
import { Buildings, CaretDown, MagnifyingGlass, UserPlus } from '@phosphor-icons/react';
import { Download, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ListEmptyState } from '@/components/common/ListEmptyState';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from '@/components/ui/sonner';
import { useCompanies, useDeleteCompanies } from '@/hooks/queries/useCompanies';
import {
  HeadCell, CellText, SearchBox, TableToolbar, TableFooter, RowCheckbox, BulkBar, downloadCsv, mutedDash,
  tableCardClass, tableCardStyle, theadClass, tbodyClass, trClass, tdClass, iconButtonClass, primaryButtonClass,
} from '@/components/features/contacts/tableParts';
import { CompanyDialog } from '@/components/features/companies/CompanyDialog';
import { formatPhoneNumber } from '@/lib/utils/contactUtils';
import type { Company } from '@/services/companiesService';
import type { Contact } from '@/lib/types/contacts';

interface Props {
  organizationId?: string;
  contacts: Contact[];
  onOpenContact: (contact: Contact) => void;
  onAddPerson: (company: Company) => void;
}

type SortField = 'name' | 'billing_city';

// Linked by company_id; contacts from before linking count when their typed company name matches.
const peopleOf = (company: Company, contacts: Contact[]) =>
  contacts.filter(c => c.company_id === company.id ||
    (!c.company_id && !!c.company_name && c.company_name.trim().toLowerCase() === company.name.trim().toLowerCase()));
const placeOf = (c: Company) => [c.billing_city, c.billing_state].filter(Boolean).join(', ');
// Companies have no email of their own; the first linked person's stands in.
const emailOf = (people: Contact[]) => people.find(p => p.emails[0])?.emails[0] ?? '';

export function CompaniesPanel({ organizationId, contacts, onOpenContact, onAddPerson }: Props) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Company | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState<string[]>([]);

  // Active status isn't something dealers manage here, so every company shows.
  const { data: companies = [], isLoading } = useCompanies(organizationId, true);
  const remove = useDeleteCompanies();

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = term
      ? companies.filter(c => c.name.toLowerCase().includes(term) || placeOf(c).toLowerCase().includes(term))
      : companies;
    const key = (c: Company) => (sortField === 'name' ? c.name : placeOf(c)).toLowerCase();
    return [...list].sort((a, b) => (sortDir === 'asc' ? 1 : -1) * key(a).localeCompare(key(b)));
  }, [companies, search, sortField, sortDir]);

  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, pages - 1);
  const pageRows = rows.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const allSelected = pageRows.length > 0 && pageRows.every(c => selected.has(c.id));
  const clear = () => setSelected(new Set());
  const toggle = (id: string, on: boolean) => setSelected(prev => { const n = new Set(prev); if (on) n.add(id); else n.delete(id); return n; });
  const sortBy = (f: SortField) => {
    setPage(0);
    if (sortField === f) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    else { setSortField(f); setSortDir('asc'); }
  };
  const dirFor = (f: SortField) => (sortField === f ? sortDir : null);
  // Search hides rows, so drop the selection rather than let hidden ids be deleted.
  const changeSearch = (v: string) => { setSearch(v); setPage(0); clear(); };

  const exportRows = (list: Company[], name: string) =>
    downloadCsv(name, ['Company', 'People', 'Email', 'Phone', 'Billing Address'], list.map(c => {
      const people = peopleOf(c, contacts);
      const street = [c.billing_address_line1, c.billing_address_line2].filter(Boolean).join(', ');
      return [c.name, people.map(p => p.full_name).join('; '), emailOf(people), c.phone ?? '', [street, placeOf(c), c.billing_postal_code].filter(Boolean).join(', ')];
    }));

  async function confirmDelete() {
    try {
      await remove.mutateAsync(deleting);
      clear();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete.');
    } finally {
      setDeleting([]);
    }
  }

  const openNew = () => { setEditing(null); setDialogOpen(true); };
  const noCompanies = !isLoading && companies.length === 0;
  const newCompanyButton = (
    <Button onClick={openNew} disabled={!organizationId} size="sm" className={primaryButtonClass}>
      <Plus className="h-4 w-4" />
      New company
    </Button>
  );

  return (
    <>
      <div style={tableCardStyle} className={tableCardClass}>
        <TableToolbar>
          <SearchBox value={search} onChange={changeSearch} placeholder="Search by name or city..." />
          {selected.size > 0 ? (
            <BulkBar
              count={selected.size}
              onClear={clear}
              onExport={() => exportRows(companies.filter(c => selected.has(c.id)), 'companies_selected')}
              onDelete={() => setDeleting([...selected])}
              deleting={remove.isPending}
            />
          ) : (
            <>
              <Button variant="outline" size="sm" onClick={() => exportRows(companies, 'companies_all')} disabled={!companies.length} className={iconButtonClass} title="Export all">
                <Download className="h-4 w-4" />
              </Button>
              {!noCompanies && newCompanyButton}
            </>
          )}
        </TableToolbar>

        {isLoading ? (
          <div className="flex h-64 items-center justify-center">
            <p className="text-[13.5px] text-[var(--content-muted-text)]">Loading companies...</p>
          </div>
        ) : rows.length === 0 ? (
          search ? (
            <ListEmptyState icon={MagnifyingGlass} title="No results found" description={`No companies match "${search}". Try the company name or its city.`}>
              <Button variant="outline" size="sm" className="h-9" onClick={() => changeSearch('')}>
                <X className="mr-2 h-4 w-4" />
                Clear Search
              </Button>
            </ListEmptyState>
          ) : (
            <ListEmptyState icon={Buildings} title="No companies yet" description="Add the firms your contacts work for, or type a company on a contact and it's added here.">
              {noCompanies && newCompanyButton}
            </ListEmptyState>
          )
        ) : (
          <>
            <div className="max-h-[600px] overflow-y-auto overflow-x-hidden">
              <table className="w-full border-collapse font-table" style={{ fontFamily: 'var(--font-table)', tableLayout: 'fixed' }}>
                <thead className={theadClass}>
                  <tr>
                    <th className="h-10 w-10 px-1 py-1">
                      <RowCheckbox checked={allSelected} onChange={on => setSelected(on ? new Set(pageRows.map(c => c.id)) : new Set())} label="Select all companies" />
                    </th>
                    <HeadCell sortDir={dirFor('name')} onSort={() => sortBy('name')}>Name</HeadCell>
                    <HeadCell width="20%">People</HeadCell>
                    <HeadCell width="22%">Email</HeadCell>
                    <HeadCell width="15%">Phone</HeadCell>
                    <HeadCell width="16%" sortDir={dirFor('billing_city')} onSort={() => sortBy('billing_city')}>Billing</HeadCell>
                    <th className="h-10 w-12 px-2 py-1" />
                  </tr>
                </thead>
                <tbody className={tbodyClass}>
                  {pageRows.map(company => {
                    const people = peopleOf(company, contacts);
                    const email = emailOf(people);
                    return (
                      <tr key={company.id} className={`${trClass} ${selected.has(company.id) ? 'bg-[var(--content-table-row-hover)]' : ''}`}>
                        <td className="px-1 py-1.5">
                          <RowCheckbox checked={selected.has(company.id)} onChange={on => toggle(company.id, on)} label={`Select ${company.name}`} />
                        </td>
                        <td className={tdClass}>
                          <span className="block truncate font-medium" title={company.name}>{company.name}</span>
                        </td>
                        <td className={tdClass}>
                          <PeopleMenu company={company} people={people} onOpen={onOpenContact} onAdd={onAddPerson} />
                        </td>
                        <td className={tdClass}>{email ? <CellText primary={email} /> : mutedDash}</td>
                        <td className={`${tdClass} tabular-nums`}>{company.phone ? <CellText primary={formatPhoneNumber(company.phone)} /> : mutedDash}</td>
                        <td className={tdClass}>{placeOf(company) ? <CellText primary={placeOf(company)} /> : mutedDash}</td>
                        <td className="px-2 py-1.5 text-center">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button className="flex h-8 w-8 items-center justify-center p-0 text-gray-400 transition-colors hover:text-gray-600" aria-label="Company actions">
                                <MoreHorizontal className="h-4 w-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => { setEditing(company); setDialogOpen(true); }}>
                                <Pencil className="mr-2 h-4 w-4" />
                                Edit
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => onAddPerson(company)}>
                                <UserPlus className="mr-2 h-4 w-4" />
                                Add person
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => setDeleting([company.id])} className="text-red-600 focus:text-red-600">
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TableFooter
              total={rows.length}
              page={safePage}
              pageSize={pageSize}
              onPage={p => { setPage(p); clear(); }}
              onPageSize={n => { setPageSize(n); setPage(0); clear(); }}
            />
          </>
        )}
      </div>

      {organizationId && (
        <CompanyDialog open={dialogOpen} onOpenChange={setDialogOpen} organizationId={organizationId} company={editing} />
      )}

      <AlertDialog open={deleting.length > 0} onOpenChange={open => !open && setDeleting([])}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting.length === 1 ? 'Company' : `${deleting.length} Companies`}</AlertDialogTitle>
            <AlertDialogDescription>
              The people stay in Contacts and proposals keep their history; they just lose the link to {deleting.length === 1 ? 'this company' : 'these companies'}. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-red-600 hover:bg-red-700" disabled={remove.isPending}>
              {remove.isPending ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function PeopleMenu({ company, people, onOpen, onAdd }: {
  company: Company; people: Contact[]; onOpen: (c: Contact) => void; onAdd: (c: Company) => void;
}) {
  if (!people.length) {
    return (
      <button type="button" onClick={() => onAdd(company)} className="flex items-center gap-1.5 text-[13.5px] text-[var(--content-muted-text)] hover:text-[var(--brand-coral-ink)]">
        <UserPlus className="h-4 w-4" aria-hidden /> Add person
      </button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="group -mx-2 flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-[13.5px] text-[var(--content-header-text)] hover:bg-[var(--accent-cream)] data-[state=open]:bg-[var(--accent-cream)]">
        <span className="truncate">{people.length === 1 ? people[0]!.full_name : `${people.length} people`}</span>
        <CaretDown className="h-3.5 w-3.5 shrink-0 text-[var(--content-muted-text)] transition-transform duration-200 group-data-[state=open]:rotate-180" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-xs font-medium text-[var(--content-muted-text)]">People at {company.name}</DropdownMenuLabel>
        {people.map(p => (
          <DropdownMenuItem key={p.id} onSelect={() => onOpen(p)} className="flex-col items-start gap-0">
            <span className="text-sm text-[var(--content-header-text)]">{p.full_name}</span>
            {(p.emails[0] ?? p.phones?.[0]?.number) && (
              <span className="text-xs text-[var(--content-muted-text)]">{p.emails[0] ?? p.phones?.[0]?.number}</span>
            )}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onAdd(company)} className="gap-2 text-[var(--brand-coral-ink)]">
          <UserPlus className="h-4 w-4" aria-hidden /> Add person
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
