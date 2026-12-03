// Companies tab of Contacts: the billing accounts (bill-to, terms, tax exempt).
// Retiring one deactivates rather than deletes, because order history points at it.

import { useMemo, useState } from 'react';
import { Archive, Buildings, Plus, MagnifyingGlass } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { StatusChip } from '@/components/common/backoffice';
import { ListEmptyState } from '@/components/common/ListEmptyState';
import { useCompanies } from '@/hooks/queries/useCompanies';
import { CompanyDialog } from '@/components/features/companies/CompanyDialog';
import type { Company } from '@/services/companiesService';

export function CompaniesPanel({ organizationId }: { organizationId?: string }) {
  const [showInactive, setShowInactive] = useState(false);
  const [search, setSearch] = useState('');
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
      className="h-9 bg-coral hover:bg-coral-dark text-white"
    >
      <Plus className="w-4 h-4 mr-2" weight="bold" />
      New Company
    </Button>
  );

  const th = 'px-3 py-1 text-left text-xs font-medium text-gray-500 h-9 border-r border-gray-200 dark:border-gray-700 last:border-r-0';
  const td = 'px-3 py-1.5 text-sm text-gray-900 dark:text-gray-100 border-r border-gray-100 dark:border-gray-700 last:border-r-0';
  const muted = <span className="text-muted-foreground">-</span>;

  return (
    <>
      {/* Same card, toolbar and table as Contacts */}
      <div className="border border-gray-200 bg-white dark:bg-[var(--content-card-bg)] dark:border-[var(--content-card-border)] shadow-sm rounded-lg overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center gap-3 py-4 px-4 border-b border-gray-200 dark:border-[var(--content-card-border)]">
          <div className="relative flex-1">
            <MagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by name or city..."
              className="w-full h-9 pl-10 pr-3 text-sm border border-gray-300 dark:border-[var(--input-border)] rounded-md focus:outline-none focus:ring-1 focus:ring-[var(--sidebar-icon-active)] focus:border-[var(--sidebar-icon-active)] dark:bg-[var(--input-bg)] dark:text-[var(--input-text)]"
            />
          </div>
          <Button
            variant={showInactive ? 'default' : 'outline'}
            size="sm"
            onClick={() => setShowInactive(!showInactive)}
            className={showInactive ? 'h-9 bg-coral hover:bg-coral-dark text-white' : 'h-9'}
          >
            <Archive className="w-4 h-4 mr-2" weight={showInactive ? 'fill' : 'regular'} />
            Inactive
          </Button>
          {!noCompanies && newCompanyButton}
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center h-64">
            <p className="text-sm text-muted-foreground">Loading companies...</p>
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
          <div className="overflow-x-auto">
            <table className="w-full border-collapse font-table">
              <thead className="bg-[#EE6C4D]/10 border-b border-[#EE6C4D]/20">
                <tr>
                  <th className={th}>Company</th>
                  <th className={th}>Type</th>
                  <th className={th}>Bill to</th>
                  <th className={th}>Phone</th>
                  <th className={th}>Terms</th>
                  <th className={th}>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {filtered.map(company => {
                  const where = [company.billing_city, company.billing_state].filter(Boolean).join(', ');
                  return (
                    <tr
                      key={company.id}
                      onClick={() => {
                        setEditing(company);
                        setDialogOpen(true);
                      }}
                      className="h-11 cursor-pointer transition-colors hover:bg-gray-50/50 dark:hover:bg-[var(--content-table-row-hover)]"
                    >
                      <td className={td}>
                        {company.name}
                        {company.legal_name && company.legal_name !== company.name && (
                          <span className="block text-xs text-gray-500">{company.legal_name}</span>
                        )}
                      </td>
                      <td className={td}>
                        <StatusChip tone={company.company_type === 'Customer' ? 'info' : 'neutral'} size="sm">
                          {company.company_type}
                        </StatusChip>
                      </td>
                      <td className={td}>{where || muted}</td>
                      <td className={`${td} tabular-nums`}>{company.phone ?? muted}</td>
                      <td className={td}>
                        {company.payment_terms ?? muted}
                        {company.tax_exempt && (
                          <StatusChip tone="neutral" size="sm" className="ml-1.5">
                            Tax exempt
                          </StatusChip>
                        )}
                      </td>
                      <td className={td}>
                        {company.is_active ? (
                          'Active'
                        ) : (
                          <StatusChip tone="neutral" size="sm">Inactive</StatusChip>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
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
