/**
 * Enhanced Proposals Table
 */

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  SortingState,
  VisibilityState,
  PaginationState,
  ColumnResizeMode,
  ColumnSizingState,
} from '@tanstack/react-table';
import { ChevronDown, ChevronUp, ArrowUpDown, Archive, Search, X, FileText } from 'lucide-react';
import { Button } from "@/components/ui/button";
import type { Proposal } from "@/services/proposalsService";
import { ProposalsTableToolbar } from './components/ProposalsTableToolbar';
import { BidVariationRows } from './BidVariationRows';
import { proposalColumns, COLUMN_LABELS, HIDDEN_BY_DEFAULT } from './proposalColumns';
import { groupKey } from '@/utils/proposalVersionGrouping';
import useEnhancedProposalSearch from '@/hooks/useEnhancedProposalSearch';
import { usePagePreferences } from '@/stores';
import { trackEvent } from '@/lib/analytics';
import { TableFooter } from '@/components/features/contacts/tableParts';

interface EnhancedProposalsTableProps {
  proposals: Proposal[];
  onEditProposal: (proposal: Proposal, variationId?: string) => void;
  onCreateProposal?: () => void;
  creatingProposal?: boolean;
  onArchiveProposal?: (id: string) => void;
  onUnarchiveProposal?: (id: string) => void;
  showArchived?: boolean;
  archivedCount?: number;
  onToggleArchive?: () => void;
  onBulkDelete?: (ids: string[]) => void;
  onBulkStatusChange?: (ids: string[], status: string) => void;
  onExportCSV?: (data: Proposal[]) => void;
  onExportPDF?: (data: Proposal[]) => void;
}

// Short, predictable content; the rest split the remaining width evenly.
const FIXED_COLUMNS = new Set(['select', 'proposal_number', 'status', 'due_date', 'created_at', 'submitted_at', 'won_at', 'updated_at', 'actions']);

export const EnhancedProposalsTable: React.FC<EnhancedProposalsTableProps> = ({
  proposals,
  onEditProposal,
  onCreateProposal,
  creatingProposal,
  onArchiveProposal,
  onUnarchiveProposal,
  showArchived = false,
  archivedCount = 0,
  onToggleArchive,
  onBulkDelete,
  onBulkStatusChange,
  onExportCSV,
  onExportPDF,
}) => {
  // Centralized page preferences from UI store (persisted to localStorage)
  const {
    expandedRows: expanded = {},
    columnVisibility: storedColumnVisibility = {},
    dataDensity = 'comfortable',
    pageSize: storedPageSize = 10,
    toggleExpandedRow,
    setColumnVisibility: setStoredColumnVisibility,
    setDataDensity,
    setPageSize: setStoredPageSize,
  } = usePagePreferences('proposals');

  // State
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const [searchInput, setSearchInput] = useState(''); // Local input state for immediate feedback
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({ ...HIDDEN_BY_DEFAULT, ...storedColumnVisibility });
  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>({});
  const [rowSelection, setRowSelection] = useState({});
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: storedPageSize });
  const [columnVisibilityOpen, setColumnVisibilityOpen] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const columnResizeMode: ColumnResizeMode = 'onChange';
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Debounced search - updates globalFilter after user stops typing
  const handleSearchChange = useCallback((value: string) => {
    setSearchInput(value); // Update input immediately for responsive UI
    setShowSuggestions(true);

    // Clear existing timer
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    // Debounce the actual filter update (150ms delay)
    debounceTimerRef.current = setTimeout(() => {
      setGlobalFilter(value);
      if (value.trim()) {
        trackEvent('search_performed', { context: 'proposals' });
      }
    }, 150);
  }, []);

  // Clear search handler
  const clearSearch = useCallback(() => {
    setSearchInput('');
    setGlobalFilter('');
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
  }, []);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // Handle column visibility changes - sync to store
  const handleColumnVisibilityChange = useCallback((updater: VisibilityState | ((old: VisibilityState) => VisibilityState)) => {
    setColumnVisibility((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      // Sync to store (avoid calling if empty initial state)
      if (Object.keys(next).length > 0) {
        setStoredColumnVisibility(next);
      }
      return next;
    });
  }, [setStoredColumnVisibility]);

  // Handle pagination changes - sync page size to store
  const handlePaginationChange = useCallback((updater: PaginationState | ((old: PaginationState) => PaginationState)) => {
    setPagination((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      // Sync page size to store if changed
      if (next.pageSize !== prev.pageSize) {
        setStoredPageSize(next.pageSize);
      }
      return next;
    });
  }, [setStoredPageSize]);

  // Enhanced search with Fuse.js
  const { search, getSearchSuggestions } = useEnhancedProposalSearch(proposals);

  // Filter proposals using enhanced search
  const filteredProposals = useMemo(() => {
    if (!globalFilter.trim()) return proposals;
    const results = search(globalFilter);
    return results.map(r => r.item);
  }, [proposals, globalFilter, search]);

  // Get search suggestions (based on searchInput for immediate feedback)
  const searchSuggestions = useMemo(() => {
    if (!searchInput.trim() || searchInput.length < 2) return [];
    return getSearchSuggestions(searchInput, 5);
  }, [searchInput, getSearchSuggestions]);

  const columns = useMemo(
    () => proposalColumns(expanded, toggleExpandedRow, { onEdit: (p) => onEditProposal(p), onDelete: onBulkDelete && ((id) => onBulkDelete([id])) }),
    [expanded, toggleExpandedRow, onEditProposal, onBulkDelete]
  );

  const table = useReactTable({
    data: filteredProposals,
    columns,
    state: { sorting, globalFilter, columnVisibility, columnSizing, rowSelection, pagination },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: handleColumnVisibilityChange,
    onColumnSizingChange: setColumnSizing,
    onRowSelectionChange: setRowSelection,
    onPaginationChange: handlePaginationChange,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    enableRowSelection: true,
    enableColumnResizing: true,
    columnResizeMode,
  });

  const rowHeight = dataDensity === 'compact' ? 'h-9' : dataDensity === 'comfortable' ? 'h-11' : 'h-14';
  const headerHeight = dataDensity === 'compact' ? 'h-10' : 'h-12';
  const paddingY = dataDensity === 'compact' ? 'py-1' : dataDensity === 'comfortable' ? 'py-1.5' : 'py-2';

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Table with integrated header */}
      <div style={{ borderRadius: 'var(--radius-quotes-table, 8px)' }} className="flex min-h-0 flex-1 flex-col border border-gray-200 bg-white dark:bg-[var(--content-card-bg)] dark:border-[var(--content-card-border)] shadow-sm overflow-hidden">
        {/* Combined Search and Toolbar */}
        <div className="flex shrink-0 items-center py-4 px-4 bg-white dark:bg-[var(--content-card-bg)] border-b border-gray-200 dark:border-[var(--content-card-border)] min-h-[72px]">
          {/* Enhanced Search Input with Suggestions */}
          {/* min-w-0: the search gives way so the bulk bar always fits. */}
          <div className="relative min-w-0 flex-1 mr-4">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4 z-10" />
            <input
              type="text"
              placeholder="Search by name, client, proposal #... (e.g. client:Acme)"
              value={searchInput}
              onChange={(e) => handleSearchChange(e.target.value)}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
              className="w-full h-9 pl-10 pr-20 text-sm border border-gray-300 dark:border-[var(--input-border)] rounded-md focus:outline-none focus:ring-1 focus:ring-[var(--sidebar-icon-active)] dark:focus:ring-[var(--sidebar-icon-active)] focus:border-[var(--sidebar-icon-active)] dark:bg-[var(--input-bg)] dark:text-[var(--input-text)]"
            />
            <div className="absolute right-1 top-1/2 transform -translate-y-1/2 flex items-center space-x-1 z-10">
              {searchInput && (
                <Button aria-label="Clear search" variant="ghost" size="sm" onClick={clearSearch} className="w-8 h-6 p-0 rounded-full">
                  <X className="w-3 h-3" />
                </Button>
              )}
            </div>

            {/* Search Suggestions Dropdown */}
            {showSuggestions && searchSuggestions.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-md shadow-lg z-50 max-h-48 overflow-y-auto">
                {searchSuggestions.map((suggestion, index) => (
                  <button
                    key={index}
                    className="w-full px-4 py-2 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-2"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setSearchInput(suggestion);
                      setGlobalFilter(suggestion);
                      setShowSuggestions(false);
                    }}
                  >
                    <Search className="w-3 h-3 text-gray-400" />
                    <span className="truncate">{suggestion}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Toolbar */}
          <ProposalsTableToolbar
            table={table}
            dataDensity={dataDensity}
            setDataDensity={setDataDensity}
            columnVisibilityOpen={columnVisibilityOpen}
            setColumnVisibilityOpen={setColumnVisibilityOpen}
            columnLabels={COLUMN_LABELS}
            showArchived={showArchived}
            archivedCount={archivedCount}
            onToggleArchive={onToggleArchive}
            onArchiveOrRestore={showArchived ? onUnarchiveProposal : onArchiveProposal}
            onCreateProposal={onCreateProposal}
            creatingProposal={creatingProposal}
            onBulkDelete={onBulkDelete}
            onBulkStatusChange={onBulkStatusChange}
            onExportCSV={onExportCSV}
            onExportPDF={onExportPDF}
          />
        </div>

        {/* Table Area: the only part that scrolls */}
        <div className="relative min-h-0 flex-1">
          <div className="h-full overflow-auto scroll-smooth">
            <table
              className="w-full border-collapse font-table"
              style={{
                fontFamily: 'var(--font-table)',
                width: '100%',
                tableLayout: 'fixed',
              }}
            >
              <thead className="sticky top-0 z-10 border-b border-[var(--line)] bg-[var(--table-header-bg)] dark:bg-[var(--content-card-bg)]">
                {table.getHeaderGroups().map(headerGroup => (
                  <tr key={headerGroup.id}>
                    {headerGroup.headers.map((header) => {
                      const isSelectColumn = header.id === 'select';
                      const isActionsColumn = header.id === 'actions';
                      const columnPadding = isSelectColumn ? 'pl-4 pr-1' : 'px-3';
                      const canResize = header.column.getCanResize() && !isSelectColumn && !isActionsColumn;

                      return (
                        <th
                          key={header.id}
                          className={`relative ${columnPadding} py-1 text-left text-sm font-semibold text-[var(--content-muted-text)] whitespace-nowrap ${headerHeight} group`}
                          // Fixed layout shares the leftover width evenly among columns with no width.
                          style={{ width: FIXED_COLUMNS.has(header.id) || columnSizing[header.id] ? header.getSize() : undefined }}
                        >
                          {header.isPlaceholder ? null : (
                            <div
                              className={`flex items-center ${isSelectColumn ? 'justify-center' : 'gap-1'} ${header.column.getCanSort() ? 'cursor-pointer select-none hover:text-[var(--content-header-text)] rounded p-1 -m-1' : ''}`}
                              onClick={header.column.getToggleSortingHandler()}
                            >
                              {flexRender(header.column.columnDef.header, header.getContext())}
                              {header.column.getCanSort() && (
                                <div className="flex flex-col">
                                  {header.column.getIsSorted() === 'asc' ? (
                                    <ChevronUp className="w-4 h-4 text-[var(--brand-coral-ink)]" />
                                  ) : header.column.getIsSorted() === 'desc' ? (
                                    <ChevronDown className="w-4 h-4 text-[var(--brand-coral-ink)]" />
                                  ) : (
                                    <ArrowUpDown className="w-4 h-4 opacity-0 group-hover:opacity-60 transition-opacity" />
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                          {/* Column Resize Handle */}
                          {canResize && (
                            <div
                              onMouseDown={header.getResizeHandler()}
                              onTouchStart={header.getResizeHandler()}
                              className={`absolute right-0 top-0 h-full w-1 cursor-col-resize select-none touch-none opacity-0 group-hover:opacity-100 transition-opacity ${
                                header.column.getIsResizing() ? 'bg-[var(--brand-coral)] opacity-100' : 'bg-[var(--line)]'
                              }`}
                            />
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-[var(--content-table-border)]">
                {table.getRowModel().rows.length === 0 ? (
                  <tr>
                    <td colSpan={table.getVisibleLeafColumns().length} className="py-20">
                      <div className="flex flex-col items-center justify-center text-center">
                        {globalFilter ? (
                          <>
                            <Search className="w-12 h-12 text-gray-300 dark:text-gray-600 mb-4" />
                            <p className="text-base font-semibold text-[var(--content-header-text)] mb-1">
                              No results found
                            </p>
                            <p className="text-sm text-[var(--content-muted-text)] mb-5">
                              No proposals match "{globalFilter}". Try a different search term.
                            </p>
                            <Button
                              variant="outline"
                              size="default"
                              onClick={clearSearch}
                            >
                              <X className="w-4 h-4 mr-2" />
                              Clear Search
                            </Button>
                          </>
                        ) : showArchived ? (
                          <>
                            <Archive className="w-12 h-12 text-gray-300 dark:text-gray-600 mb-4" />
                            <p className="text-base font-semibold text-[var(--content-header-text)] mb-1">
                              No archived proposals
                            </p>
                            <p className="text-sm text-[var(--content-muted-text)]">
                              Archived proposals will appear here.
                            </p>
                          </>
                        ) : (
                          <>
                            <FileText className="w-12 h-12 text-gray-300 dark:text-gray-600 mb-4" />
                            <p className="text-base font-semibold text-[var(--content-header-text)] mb-1">
                              No proposals...
                            </p>
                            <p className="text-sm text-[var(--content-muted-text)]">
                              Create or import one with the + button above.
                            </p>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : table.getRowModel().rows.map(row => {
                  const proposal = row.original;
                  const isExpanded = expanded[groupKey(proposal)];
                  const openRow = () => onEditProposal(proposal);

                  return (
                    <React.Fragment key={row.id}>
                      {/* Main Row */}
                      <tr
                        className={`group transition-colors ${rowHeight} hover:bg-[var(--content-table-row-hover)] cursor-pointer`}
                        onClick={openRow}
                      >
                        {row.getVisibleCells().map((cell) => {
                          const isSelectColumn = cell.column.id === 'select';
                          const columnPadding = isSelectColumn ? 'pl-4 pr-1' : 'px-3';
                          const columnBorder = '';
                          return (
                            <td key={cell.id} className={`${columnPadding} ${paddingY} text-sm ${columnBorder}`} style={{ width: cell.column.getSize() }}
                              // A near miss on the checkbox shouldn't open the proposal.
                              onClick={isSelectColumn ? e => e.stopPropagation() : undefined}>
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </td>
                          );
                        })}
                      </tr>

                      {isExpanded && proposal.variations && (
                        <BidVariationRows bid={proposal} table={table} onOpen={(vid) => onEditProposal(proposal, vid)} />
                      )}

                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <TableFooter
          total={table.getFilteredRowModel().rows.length}
          page={pagination.pageIndex}
          pageSize={pagination.pageSize}
          onPage={table.setPageIndex}
          onPageSize={table.setPageSize}
        />
      </div>
    </div>
  );
};
