/**
 * Proposals Page
 */

import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUser } from '@/auth';
import { useCurrentOrganization } from '@/hooks/queries/useOrganization';
import {
  useProposals,
  useDeleteProposal,
  useUpdateProposalStatus,
  useArchiveProposal,
  useUnarchiveProposal,
  useSetMainVersion,
  useCreateProposalVersion,
  useDeleteVersionGroup,
  useDeleteVersionWithPromotion,
  type Proposal,
} from '@/hooks/queries/useProposals';
import { useBidsList } from '@/hooks/queries/useBids';
import { isQuoteProposal, withQuoteDetails } from '@/utils/bidProposalRows';
import { createBid } from '@/services/bidsService';
import { toast } from '@/components/ui/sonner';
import { PageContent } from '@/components/common/layout';
import { OpenAsPanelButton } from '@/components/features/panels/OpenAsPanelButton';
import { EnhancedProposalsTable } from '@/components/features/proposals/table/EnhancedProposalsTable';
import { ImportProposalDialog } from '@/components/features/proposals/import';
import { groupProposalsByVersion } from '@/utils/proposalVersionGrouping';
import { formatTimestamp } from '@/lib/utils';
import { sendProposalToProjectBoard } from '@/services/proposalsService';
import { checkApprovalRequired, requestApproval, approveProposal, getLatestApprovalRequest } from '@/services/proposalApprovalService';
import { ApprovalRequestDialog } from '@/components/features/proposals/ApprovalRequestDialog';
import { ManageRemindersDialog } from '@/components/features/signing/ManageRemindersDialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

// Month-over-month change, measured on what happened in each month.
function StatTile({ label, value, delta: [current, previous] }: { label: string; value: string; delta: readonly [number, number] }) {
  const pct = previous > 0 ? ((current - previous) / previous) * 100 : null;
  return (
    <div className="rounded-xl border border-gray-200 bg-[var(--content-card-bg)] p-4 dark:border-gray-700">
      <p className="text-sm text-[var(--content-muted-text)]">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--content-header-text)]">{value}</p>
      <p
        className={`mt-1 text-xs ${
          pct === null || pct === 0
            ? 'text-[var(--content-muted-text)]'
            : pct > 0
              ? 'text-green-600 dark:text-green-400'
              : 'text-red-600 dark:text-red-400'
        }`}
      >
        {pct === null ? 'No data last month' : `${pct > 0 ? '+' : ''}${pct.toFixed(1)}% vs last month`}
      </p>
    </div>
  );
}

export default function Proposals() {
  const navigate = useNavigate();
  const user = useUser();
  const { organization, role } = useCurrentOrganization(user?.id || '', !!user?.id);

  // Data fetching
  // One table: quoting-flow rows are proposals too; their variations and price come from useBidsList.
  const { data: proposals = [], isLoading: proposalsLoading } = useProposals(organization?.id);
  const { data: quoteDetails = [], isLoading: detailsLoading } = useBidsList(organization?.id);
  const isLoading = proposalsLoading || detailsLoading;
  const allProposals = useMemo(() => {
    const byId = new Map(quoteDetails.map(d => [d.id, d]));
    return proposals.map(p => withQuoteDetails(p, byId.get(p.id)));
  }, [proposals, quoteDetails]);
  const [creating, setCreating] = useState(false);
  // New proposals start empty and open straight into the chat, which asks for the quote.
  const startProposal = async () => {
    if (!organization?.id || creating) return;
    setCreating(true);
    try {
      const bid = await createBid(organization.id, 'New proposal');
      navigate(`/bids/${bid.id}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not start the proposal.');
    } finally {
      setCreating(false);
    }
  };

  // Mutation hooks
  const deleteMutation = useDeleteProposal();
  const deleteVersionGroupMutation = useDeleteVersionGroup();
  const deleteVersionWithPromotionMutation = useDeleteVersionWithPromotion();
  const updateStatusMutation = useUpdateProposalStatus();
  const archiveMutation = useArchiveProposal();
  const unarchiveMutation = useUnarchiveProposal();
  const setMainVersionMutation = useSetMainVersion();
  const createVersionMutation = useCreateProposalVersion();

  const isAdmin = role === 'Owner' || role === 'Admin';

  // Local state
  const [showArchived, setShowArchived] = useState(false);
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [approvalDialog, setApprovalDialog] = useState<{
    open: boolean;
    proposalIds: string[];
    proposalNumber?: string;
  }>({ open: false, proposalIds: [] });
  const [remindersDialog, setRemindersDialog] = useState<{
    open: boolean;
    proposalId: string;
    proposalNumber?: string;
  }>({ open: false, proposalId: '' });
  // "Proposal won — set up billing in the project" prompt
  const [wonProjectPrompt, setWonProjectPrompt] = useState<{
    open: boolean;
    proposalNumber: string | null;
  }>({ open: false, proposalNumber: null });

  // Filter proposals by archived status
  const activeProposals = useMemo(() => allProposals.filter(p => !p.archived), [allProposals]);
  const archivedProposals = useMemo(() => allProposals.filter(p => p.archived), [allProposals]);
  const displayedProposals = showArchived ? archivedProposals : activeProposals;

  // Calculate stats from main versions only (for version groups)
  const stats = useMemo(() => {
    // Group proposals by version and count only main versions for accurate stats
    const groups = groupProposalsByVersion(activeProposals);
    const mainVersions = groups.map(g => g.mainVersion);

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    // [this month, last month] counts by the given timestamp
    const byMonth = (list: typeof mainVersions, at: (p: (typeof mainVersions)[number]) => string | null | undefined) => {
      const dates = list.map(at).filter(Boolean).map(d => new Date(d!));
      return [
        dates.filter(d => d >= monthStart).length,
        dates.filter(d => d >= lastMonthStart && d < monthStart).length,
      ] as const;
    };
    const active = mainVersions.filter(p => p.status === 'Draft' || p.status === 'Submitted');
    const valueIn = (from: Date, to?: Date) =>
      active
        .filter(p => { if (!p.created_at) return false; const d = new Date(p.created_at); return d >= from && (!to || d < to); })
        .reduce((sum, p) => sum + (p.total_value || 0), 0);

    // Total value from main versions (only active: Draft, Submitted)
    const totalValue = mainVersions
      .filter(p => p.status === 'Draft' || p.status === 'Submitted')
      .reduce((sum, p) => sum + (p.total_value || 0), 0);

    return {
      totalProposals: mainVersions.length,
      created: byMonth(mainVersions, p => p.created_at),
      submitted: mainVersions.filter(p => p.status === 'Submitted').length,
      submittedByMonth: byMonth(mainVersions, p => p.submitted_at),
      won: mainVersions.filter(p => p.status === 'Won').length,
      wonByMonth: byMonth(mainVersions.filter(p => p.status === 'Won'), p => p.won_at),
      totalValue,
      valueByMonth: [valueIn(monthStart), valueIn(lastMonthStart, monthStart)] as const,
    };
  }, [activeProposals]);

  // Handlers
  const handleEditProposal = (proposal: Proposal, variationId?: string) => {
    navigate(proposal.source === 'bid'
      ? `/bids/${proposal.id}${variationId ? `?variation=${variationId}` : ''}`
      : `/proposals/${proposal.id}/edit`);
  };

  // Delete a single proposal (no versions)
  const handleDeleteProposal = async (id: string) => {
    try {
      await deleteMutation.mutateAsync(id);
    } catch {
      toast.error('Failed to delete proposal');
    }
  };

  // Delete entire version group (all versions)
  const handleDeleteVersionGroup = async (baseNumber: string) => {
    if (!organization?.id) return;
    try {
      await deleteVersionGroupMutation.mutateAsync({
        baseProposalNumber: baseNumber,
        organizationId: organization.id,
      });
    } catch {
      toast.error('Failed to delete version group');
    }
  };

  // Delete single version with main version promotion
  const handleDeleteVersion = async (id: string) => {
    try {
      await deleteVersionWithPromotionMutation.mutateAsync(id);
    } catch {
      toast.error('Failed to delete version');
    }
  };

  const handleStatusChange = async (id: string, status: string) => {
    // Check if this is a Member trying to change to "Submitted"
    // and approval workflow is enabled
    if (status === 'Submitted' && role === 'Member' && organization?.id && user?.id) {
      const approvalRequired = await checkApprovalRequired(organization.id);

      if (approvalRequired) {
        // Find the proposal to get its number for the dialog
        const proposal = allProposals.find(p => p.id === id);
        // Show approval dialog instead of direct status change
        setApprovalDialog({
          open: true,
          proposalIds: [id],
          proposalNumber: proposal?.proposal_number || undefined,
        });
        return;
      }
    }

    // Direct status change (for Admins/Owners or when approval not required)
    updateStatusMutation.mutate({ proposalId: id, status }, {
      onError: () => toast.error('Failed to update status'),
      onSuccess: async () => {
        // A won deal needs a project so it has a payments portal to invoice from.
        // Auto-create it (sendProposalToProjectBoard guards against duplicates),
        // then nudge admins toward the project's Payments section to set up billing.
        if (status === 'Won') {
          await sendProposalToProjectBoard(id).catch(() => undefined);
          if (isAdmin) {
            const proposal = allProposals.find(p => p.id === id);
            setWonProjectPrompt({ open: true, proposalNumber: proposal?.proposal_number ?? null });
          }
        }
      },
    });
  };

  const handleArchiveProposal = async (id: string) => {
    try {
      const groups = groupProposalsByVersion(allProposals);
      const proposal = allProposals.find(p => p.id === id);
      if (!proposal) return;

      const group = groups.find(g => g.versions.some(v => v.id === id));
      if (group && group.hasMultipleVersions && group.mainVersion.id === id) {
        await Promise.all(group.versions.map(v => archiveMutation.mutateAsync(v.id)));
      } else {
        await archiveMutation.mutateAsync(id);
      }
    } catch {
      toast.error('Failed to archive proposal');
    }
  };

  const handleUnarchiveProposal = async (id: string) => {
    try {
      // Check if this is a main version with multiple versions - unarchive ALL versions in the group
      const groups = groupProposalsByVersion(allProposals);
      const proposal = allProposals.find(p => p.id === id);
      if (!proposal) return;

      const group = groups.find(g => g.versions.some(v => v.id === id));
      if (group && group.hasMultipleVersions && group.mainVersion.id === id) {
        // This is the main version - unarchive ALL versions in the group (cascade unarchive)
        await Promise.all(group.versions.map(v => unarchiveMutation.mutateAsync(v.id)));
      } else {
        await unarchiveMutation.mutateAsync(id);
      }
    } catch {
      toast.error('Failed to restore proposal');
    }
  };

  const handleCreateVersion = async (id: string) => {
    if (allProposals.some(p => p.id === id && isQuoteProposal(p))) { // versioned inside their workspace
      toast.info("New proposals are revised in their own chat, so they weren't duplicated.", { id: 'bid-not-duplicated' });
      return;
    }
    try {
      const newVersion = await createVersionMutation.mutateAsync(id);
      navigate(`/proposals/${newVersion.id}/edit`);
    } catch {
      toast.error('Failed to create version');
    }
  };

  const handleSetMainVersion = (proposalId: string, baseNumber: string) => {
    setMainVersionMutation.mutate({ proposalId, baseProposalNumber: baseNumber }, {
      onError: () => toast.error('Failed to set main version'),
    });
  };

  const handleBulkDelete = async (all: string[]) => {
    const ids = [...new Set(all)];
    if (!window.confirm(`Delete ${ids.length} selected proposal${ids.length === 1 ? '' : 's'}?`)) return;
    try {
      await Promise.all(ids.map(id => deleteMutation.mutateAsync(id)));
    } catch {
      toast.error('Failed to delete some proposals');
    }
  };

  const handleBulkStatusChange = async (all: string[], status: string) => {
    const ids = [...new Set(all)];
    if (!ids.length) return;
    // Check if this is a Member trying to change to "Submitted" and approval is required
    if (status === 'Submitted' && role === 'Member' && organization?.id && user?.id) {
      const approvalRequired = await checkApprovalRequired(organization.id);

      if (approvalRequired) {
        // Show approval dialog for bulk approval
        setApprovalDialog({
          open: true,
          proposalIds: ids,
          proposalNumber: ids.length === 1
            ? allProposals.find(p => p.id === ids[0])?.proposal_number || undefined
            : undefined,
        });
        return;
      }
    }

    // Direct status change (for Admins/Owners or when approval not required)
    Promise.all(ids.map(id => updateStatusMutation.mutateAsync({ proposalId: id, status })))
      .catch(() => toast.error('Failed to update some proposals'));
  };

  const handleApprovalConfirm = async (comment?: string) => {
    if (!organization?.id || !user?.id) return;

    const results = await Promise.all(
      approvalDialog.proposalIds.map(id =>
        requestApproval({
          proposalId: id,
          organizationId: organization.id!,
          requestedBy: user.id!,
          comment,
        })
      )
    );

    const successCount = results.filter(r => r.success).length;
    if (successCount === approvalDialog.proposalIds.length) {
      toast.success(
        approvalDialog.proposalIds.length === 1
          ? 'Approval request sent to your admin'
          : `Approval requested for ${successCount} proposal(s)`
      );
    } else if (successCount > 0) {
      toast.warning(`Approval requested for ${successCount} of ${approvalDialog.proposalIds.length} proposals`);
    } else {
      // ApprovalRequestDialog stays open and shows this inline.
      throw new Error('Failed to request approval');
    }
  };

  // Handler for Admin/Owner to approve a pending proposal
  const handleApproveProposal = async (proposalId: string) => {
    if (!user?.id) return;

    try {
      // Get the latest approval request for this proposal
      const approvalRequest = await getLatestApprovalRequest(proposalId);
      // Falls through to the catch's generic approve-failed toast.
      if (!approvalRequest) throw new Error('No pending approval request found');

      const result = await approveProposal(approvalRequest.id, user.id);
      if (!result.success) {
        toast.error(result.error || 'Failed to approve proposal');
      }
    } catch (error) {
      console.error('Error approving proposal:', error);
      toast.error('Failed to approve proposal');
    }
  };

  const handleExportCSV = (data: Proposal[]) => {
    // Helper to escape CSV fields with commas, proposals, or newlines
    const escapeCsvField = (field: string | number | null | undefined): string => {
      const str = String(field ?? '');
      if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const formatCurrency = (amount: number): string => {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2
      }).format(amount);
    };

    const headers = ['Proposal #', 'Project Name', 'Client Name', 'Total', 'Status', 'Source', 'Created'];

    const rows = data.map(p => {
      return [
        p.proposal_number || '',
        p.project_name || 'Untitled Project',
        p.client_name || p.client_company || 'Untitled Client',
        formatCurrency(p.total_value || 0),
        p.status || 'Draft',
        p.proposal_source || '',
        formatTimestamp(p.created_at, { year: 'numeric', month: 'short', day: 'numeric' }),
      ].map(escapeCsvField).join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `proposals-export-${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportPDF = async (data: Proposal[]) => {
    try {
      const { jsPDF } = await import('jspdf');
      const autoTable = (await import('jspdf-autotable')).default;

      const doc = new jsPDF();
      doc.setFontSize(16);
      doc.text('Proposals Export', 14, 15);
      doc.setFontSize(10);
      doc.text(`Exported on: ${formatTimestamp(new Date().toISOString(), {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      })}`, 14, 25);

      const formatCurrency = (amount: number): string => {
        return new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency: 'USD',
          minimumFractionDigits: 2
        }).format(amount);
      };

      const tableData = data.map(p => [
        p.proposal_number || '',
        p.project_name || 'Untitled Project',
        p.client_name || p.client_company || 'Untitled Client',
        formatCurrency(p.total_value || 0),
        p.status || 'Draft',
        p.proposal_source || '',
        formatTimestamp(p.created_at, { year: 'numeric', month: 'short', day: 'numeric' }),
      ]);

      autoTable(doc, {
        head: [['Proposal #', 'Project Name', 'Client', 'Total', 'Status', 'Source', 'Created']],
        body: tableData,
        startY: 35,
        styles: { fontSize: 8, cellPadding: 2 },
        headStyles: {
          fillColor: [63, 81, 181],
          textColor: [255, 255, 255],
          fontSize: 9,
          fontStyle: 'bold'
        },
        alternateRowStyles: { fillColor: [245, 245, 245] },
        columnStyles: {
          0: { cellWidth: 22 },
          1: { cellWidth: 35 },
          2: { cellWidth: 30 },
          3: { cellWidth: 22, halign: 'right' },
          4: { cellWidth: 20 },
          5: { cellWidth: 25 },
          6: { cellWidth: 25 }
        }
      });

      doc.save(`proposals-export-${new Date().toISOString().split('T')[0]}.pdf`);
    } catch (error) {
      console.error('PDF export failed:', error);
      toast.error('Failed to export PDF');
    }
  };

  return (
    <PageContent
      title="Proposals"
      showPageHeader
      headerActions={<OpenAsPanelButton id="proposals" tooltip />}
      // Fit the viewport (top bar 3.5rem + frame padding 3rem) so only the table scrolls.
      className="!h-[calc(100dvh-var(--shell-top)-3rem)]"
    >
      {/* Loading State */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20">
          <div className="w-12 h-12 border-4 border-coral border-t-transparent rounded-full animate-spin mb-4"></div>
          <p className="text-[var(--content-muted-text)]">Loading proposals...</p>
        </div>
      ) : (
        <>
          {/* Statistics Cards */}
          <div className="mb-6 grid shrink-0 grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Total proposals" value={String(stats.totalProposals)} delta={stats.created} />
            <StatTile label="Submitted" value={String(stats.submitted)} delta={stats.submittedByMonth} />
            <StatTile label="Won" value={String(stats.won)} delta={stats.wonByMonth} />
            <StatTile
              label="Active value"
              value={new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(stats.totalValue)}
              delta={stats.valueByMonth}
            />
          </div>

          {/* Proposals Table (handles its own empty state) */}
          <div className="min-h-0 flex-1">
          <EnhancedProposalsTable
            proposals={displayedProposals}
            onEditProposal={handleEditProposal}
            onDeleteProposal={handleDeleteProposal}
            onDeleteVersionGroup={handleDeleteVersionGroup}
            onDeleteVersion={handleDeleteVersion}
            onStatusChange={handleStatusChange}
            onCreateVersion={handleCreateVersion}
            onCreateProposal={startProposal}
            onImportProposal={() => setShowImportDialog(true)}
            onArchiveProposal={showArchived ? undefined : handleArchiveProposal}
            onUnarchiveProposal={showArchived ? handleUnarchiveProposal : undefined}
            showArchived={showArchived}
            archivedCount={archivedProposals.length}
            onToggleArchive={() => setShowArchived(!showArchived)}
            onBulkDelete={handleBulkDelete}
            onBulkStatusChange={handleBulkStatusChange}
            onExportCSV={handleExportCSV}
            onExportPDF={handleExportPDF}
            onSetMainVersion={handleSetMainVersion}
            userRole={role || undefined}
            onApproveProposal={handleApproveProposal}
            onManageReminders={(proposalId, proposalNumber) =>
              setRemindersDialog({ open: true, proposalId, proposalNumber })
            }
          />
          </div>
        </>
      )}

      <ImportProposalDialog
        open={showImportDialog}
        onOpenChange={setShowImportDialog}
      />

      <ApprovalRequestDialog
        open={approvalDialog.open}
        onOpenChange={(open) => setApprovalDialog(prev => ({ ...prev, open }))}
        proposalNumber={approvalDialog.proposalIds.length === 1 ? approvalDialog.proposalNumber : undefined}
        onConfirm={handleApprovalConfirm}
      />

      {remindersDialog.proposalId && (
        <ManageRemindersDialog
          isOpen={remindersDialog.open}
          onClose={() => setRemindersDialog(prev => ({ ...prev, open: false }))}
          proposalId={remindersDialog.proposalId}
          proposalNumber={remindersDialog.proposalNumber}
        />
      )}

      <AlertDialog
        open={wonProjectPrompt.open}
        onOpenChange={(open) => setWonProjectPrompt(prev => ({ ...prev, open }))}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Proposal won 🎉</AlertDialogTitle>
            <AlertDialogDescription>
              {wonProjectPrompt.proposalNumber
                ? `${wonProjectPrompt.proposalNumber} now has a project. Set up phased billing in its Payments section?`
                : 'This deal now has a project. Set up phased billing in its Payments section?'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Later</AlertDialogCancel>
            <AlertDialogAction onClick={() => navigate('/project-board')}>
              Go to project board
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContent>
  );
}
