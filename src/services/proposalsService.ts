/**
 * Proposals Service
 *
 * Reads and status changes for proposals; quote proposals are created in bidsService.
 */

import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import * as authService from '@/auth/services/authService';

// ============================================================================
// Types
// ============================================================================

type ProposalRow = Database['public']['Tables']['proposals']['Row'];

export type Proposal = ProposalRow & {
  is_complete?: boolean;
  completed_at?: string; // Timestamp when proposal was first marked complete
  documents_count?: number;
  /** Set on quoting-flow rows; they open the workspace. */
  source?: 'bid';
  /** Bid rows with 2+ variations only: the numbered sub-rows (1001.1, 1001.2). */
  variations?: { id: string; number: string; name: string; totalValue: number | null }[];
};

export interface UpdateProposalData {
  status?: string;
  submitted_at?: string;
  won_at?: string;
  rejected_at?: string;
}

// ============================================================================
// Proposal Operations
// ============================================================================

/**
 * Fetch proposals for an organization
 */
export async function fetchProposals(
  organizationId: string,
  filters?: { status?: string }
): Promise<Proposal[]> {
  const session = await authService.getSession();
  if (!session?.user) {
    throw new Error('Not authenticated');
  }

  let query = supabase
    .from('proposals')
    .select('*')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false });

  // Apply filters
  if (filters?.status) {
    query = query.eq('status', filters.status);
  }

  const { data, error } = await query;

  if (error) {
    console.error('Error fetching proposals:', error);
    throw new Error(`Failed to fetch proposals: ${error.message}`);
  }

  return data || [];
}

/**
 * Fetch single proposal by ID
 */
export async function fetchProposalById(proposalId: string): Promise<Proposal> {
  const { data, error } = await supabase
    .from('proposals')
    .select('*, created_by_name')
    .eq('id', proposalId)
    .single();

  if (error) {
    console.error('Error fetching proposal:', error);
    throw new Error(`Failed to fetch proposal: ${error.message}`);
  }

  if (!data) {
    throw new Error('Proposal not found');
  }

  return data as Proposal;
}

/**
 * Update a proposal
 */
export async function updateProposal(
  proposalId: string,
  updates: UpdateProposalData
): Promise<Proposal> {
  const updatePayload = { ...updates, updated_at: new Date().toISOString() };

  const { data, error } = await (supabase
    .from('proposals')
    .update(updatePayload)
    .eq('id', proposalId)
    .select()
    .single() as any);

  if (error) {
    console.error('Error updating proposal:', error);
    throw new Error(`Failed to update proposal: ${error.message}`);
  }

  if (!data) {
    throw new Error('Failed to update proposal: No data returned');
  }

  return data as Proposal;
}

/**
 * Delete a proposal
 */
export async function deleteProposal(proposalId: string): Promise<void> {
  const { error } = await supabase
    .from('proposals')
    .delete()
    .eq('id', proposalId);

  if (error) {
    console.error('Error deleting proposal:', error);
    throw new Error(`Failed to delete proposal: ${error.message}`);
  }
}

/**
 * Archive a proposal
 */
export async function archiveProposal(proposalId: string): Promise<Proposal> {
  const { data, error } = await supabase
    .from('proposals')
    .update({
      archived: true,
      archived_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    })
    .eq('id', proposalId)
    .select()
    .single();

  if (error) {
    console.error('Error archiving proposal:', error);
    throw new Error(`Failed to archive proposal: ${error.message}`);
  }

  return data;
}

/**
 * Unarchive a proposal
 */
export async function unarchiveProposal(proposalId: string): Promise<Proposal> {
  const { data, error } = await supabase
    .from('proposals')
    .update({
      archived: false,
      archived_at: null,
      updated_at: new Date().toISOString()
    })
    .eq('id', proposalId)
    .select()
    .single();

  if (error) {
    console.error('Error unarchiving proposal:', error);
    throw new Error(`Failed to unarchive proposal: ${error.message}`);
  }

  return data;
}

/**
 * Update proposal status
 * Sends email and in-app notifications for Won/Rejected/Submitted status changes
 */
export async function updateProposalStatus(
  proposalId: string,
  status: string
): Promise<Proposal> {
  const updates: UpdateProposalData = { status };

  // Add timestamp for status transitions
  const now = new Date().toISOString();
  const normalizedStatus = status.toLowerCase();
  switch (normalizedStatus) {
    case 'submitted':
      updates.submitted_at = now;
      break;
    case 'won':
      updates.won_at = now;
      break;
    case 'rejected':
      updates.rejected_at = now;
      break;
  }

  // Update the proposal first
  console.log('[updateProposalStatus] Updating proposal:', proposalId, 'to status:', status, 'updates:', updates);
  const updatedProposal = await updateProposal(proposalId, updates);
  console.log('[updateProposalStatus] Update successful, new status:', updatedProposal.status);

  // Send notifications for significant status changes (non-blocking)
  if (['won', 'submitted', 'rejected'].includes(normalizedStatus)) {
    sendStatusChangeNotifications(updatedProposal, status).catch((err) => {
      console.error('[updateProposalStatus] Failed to send notifications:', err);
    });
  }

  return updatedProposal;
}

/**
 * Helper to send notifications after status change
 * Runs asynchronously and doesn't block the status update
 */
async function sendStatusChangeNotifications(
  proposal: Proposal,
  newStatus: string
): Promise<void> {
  // Import notification functions dynamically to avoid circular dependency
  const { sendProposalStatusEmail, notifyProposalStatusChange } = await import(
    '@/services/notificationService'
  );

  // Normalize status to proper case for notification
  const statusMap: Record<string, 'Won' | 'Rejected' | 'Submitted'> = {
    won: 'Won',
    Won: 'Won',
    rejected: 'Rejected',
    Rejected: 'Rejected',
    submitted: 'Submitted',
    Submitted: 'Submitted',
  };

  const normalizedStatus = statusMap[newStatus];
  if (!normalizedStatus) return;

  // Get the proposal creator's info for notifications
  if (!proposal.created_by || !proposal.organization_id) {
    console.warn('[sendStatusChangeNotifications] Missing creator or org ID');
    return;
  }

  // Fetch creator's profile for email
  const { data: creatorProfile } = await supabase
    .from('profiles')
    .select('email, full_name')
    .eq('id', proposal.created_by)
    .single<{ email: string | null; full_name: string | null }>();

  if (!creatorProfile?.email) {
    console.warn('[sendStatusChangeNotifications] Creator has no email');
    return;
  }

  const recipientName = creatorProfile.full_name || 'User';

  const notificationType = {
    Won: 'proposal_won',
    Rejected: 'proposal_rejected',
    Submitted: 'proposal_submitted',
  }[normalizedStatus] as 'proposal_won' | 'proposal_rejected' | 'proposal_submitted';

  // Send email notification (async, non-blocking)
  sendProposalStatusEmail({
    userId: proposal.created_by,
    organizationId: proposal.organization_id,
    recipientEmail: creatorProfile.email,
    recipientName,
    notificationType,
    proposalNumber: proposal.proposal_number || 'Proposal',
    proposalName: proposal.project_name || undefined,
    proposalId: proposal.id,
  }).catch((err) => {
    console.error('[sendStatusChangeNotifications] Email failed:', err);
  });

  // Create in-app notification (async, non-blocking)
  notifyProposalStatusChange({
    userId: proposal.created_by,
    organizationId: proposal.organization_id,
    proposalId: proposal.id,
    proposalNumber: proposal.proposal_number || 'Proposal',
    proposalName: proposal.project_name || undefined,
    newStatus: normalizedStatus,
  }).catch((err) => {
    console.error('[sendStatusChangeNotifications] In-app notification failed:', err);
  });
}
