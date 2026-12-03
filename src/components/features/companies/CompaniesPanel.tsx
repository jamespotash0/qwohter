// Companies tab of Contacts: the billing accounts (bill-to, terms, tax exempt).
// Retiring one deactivates rather than deletes, because order history points at it.

import { useMemo, useState } from 'react';
import { Archive, Buildings, Plus, MagnifyingGlass } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { StatusChip } from '@/components/common/backoffice';
import { ListEmptyState } from '@/components/common/ListEmptyState';
import { useCompanies } from '@/hooks/queries/useCompanies';
import { HeadCell, CellText, SearchBox, TableToolbar, TableFooter, mutedDash, typeTone, tableCardClass, tableCardStyle, theadClass, tbodyClass, trClass, tdClass, iconButtonClass, primaryButtonClass } from '@/components/features/contacts/tableParts';
import { CompanyDialog } from '@/components/features/companies/CompanyDialog';
import type { Company } from '@/services/companiesService';

export function CompaniesPanel({ organizationId }: { organizationId?: string }) {
  const [showInactive, setShowInactive] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [editing, setEditing] = useState<Company | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const { data: companies = [], isLoading } = useCompanies(organizationId, showInactive);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return companies;
    // Name and city, because those are the two things somebody remembers about
    // a customer they are trying to find.
    return companies.filter(
      company =>
        company.name.toLowerCase().includes(term) ||
        (company.billing_city ?? '').toLowerCase().includes(term)
    );
  }, [companies, search]);

  const openNew = () => {
    setEditing(null);
    setDialogOpen(true);
  };

  // With nothing to manage, the action lives in the empty state, not the toolbar.
  const noCompanies = !isLoading && companies.length === 0;
  const newCompanyButton = (
    <Button
      onClick={openNew}
      disabled={!organizationId}
      size="sm"
      className={primaryButtonClass}
    >
      <Plus className="w-4 h-4" weight="bold" />
      New company
    </Button>
  );

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pages - 1);
  const pageRows = filtered.slice(safePage * pageSize, (safePage + 1) * pageSize);

  return (
    <>
      <div style={tableCardStyle} className={tableCardClass}>
        <TableToolbar>
          <SearchBox value={search} onChange={v => { setSearch(v); setPage(0); }} placeholder="Search by name or city..." />
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setShowInactive(!showInactive);
              setPage(0);
            }}
            className={`${iconButtonClass} ${showInactive ? 'bg-[var(--accent-cream)] text-[var(--brand-coral-ink)] border-[var(--brand-coral)] hover:bg-[var(--accent-cream)]' : ''}`}
            title={showInactive ? 'Hide inactive companies' : 'Show inactive companies'}
          >
            <Archive className="w-4 h-4" weight={showInactive ? 'fill' : 'regular'} />
          </Button>
          {!noCompanies && newCompanyButton}
        </TableToolbar>

        {isLoading ? (
          <div className="flex items-center justify-center h-64">
            <p className="text-[13.5px] text-[var(--content-muted-text)]">Loading companies...</p>
          </div>
        ) : filtered.length === 0 ? (
          search ? (
            <ListEmptyState
              icon={MagnifyingGlass}
              title="No results found"
              description={`No companies match "${search}". Try the company name, or the city it bills from.`}
            />
          ) : (
            <ListEmptyState
              icon={Buildings}
              title="No companies yet"
              description="Add the customers you bill. An order asks for one, so this is worth doing before the first job."
            >
              {noCompanies && newCompanyButton}
            </ListEmptyState>
          )
        ) : (
          <>
            <div className="overflow-x-hidden">
              <table className="w-full border-collapse font-table" style={{ fontFamily: 'var(--font-table)', tableLayout: 'fixed' }}>
                <thead className={theadClass}>
                  <tr>
                    <HeadCell>Company</HeadCell>
                    <HeadCell width={110}>Type</HeadCell>
                    <HeadCell width="18%">Bill to</HeadCell>
                    <HeadCell width="14%">Phone</HeadCell>
                    <HeadCell width="16%">Terms</HeadCell>
                    <HeadCell width={100}>Status</HeadCell>
                  </tr>
                </thead>
                <tbody className={tbodyClass}>
                  {pageRows.map(company => {
                    const where = [company.billing_city, company.billing_state].filter(Boolean).join(', ');
                    return (
                      <tr
                        key={company.id}
                        onClick={() => {
                          setEditing(company);
                          setDialogOpen(true);
                        }}
                        className={`${trClass} cursor-pointer`}
                      >
                        <td className={tdClass}>
                          <CellText
                            primary={<span className="font-medium">{company.name}</span>}
                            secondary={company.legal_name && company.legal_name !== company.name ? company.legal_name : undefined}
                          />
                        </td>
                        <td className={tdClass}>
                          <StatusChip tone={typeTone(company.company_type)} size="sm" dot>
                            {company.company_type}
                          </StatusChip>
                        </td>
                        <td className={tdClass}>{where ? <CellText primary={where} /> : mutedDash}</td>
                        <td className={`${tdClass} tabular-nums`}>{company.phone ? <CellText primary={company.phone} /> : mutedDash}</td>
                        <td className={tdClass}>
                          <div className="flex items-center gap-1.5 min-w-0">
                            {company.payment_terms ? <span className="truncate" title={company.payment_terms}>{company.payment_terms}</span> : mutedDash}
                            {company.tax_exempt && (
                              <StatusChip tone="neutral" size="sm" className="shrink-0">Tax exempt</StatusChip>
                            )}
                          </div>
                        </td>
                        <td className={tdClass}>
                          {company.is_active ? 'Active' : <StatusChip tone="neutral" size="sm">Inactive</StatusChip>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TableFooter
              total={filtered.length}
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

      {organizationId && (
        <CompanyDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          organizationId={organizationId}
          company={editing}
        />
      )}
    </>
  );
}
