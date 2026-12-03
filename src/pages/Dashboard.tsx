import { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { PageContent } from "@/components/common/layout";
import { Plus } from '@phosphor-icons/react';
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { useCurrentOrganization } from "@/hooks/queries/useOrganization";
import { useProposals } from "@/hooks/queries/useProposals";
import { useUser, useProfile } from "@/auth";
import CreateProposalDialog, { type ProposalInitialData } from "@/components/features/proposals/creation/CreateProposalDialog";
import { groupProposalsByVersion } from "@/utils/proposalVersionGrouping";
import { TrialExpiryModal } from "@/components/trial/TrialExpiryModal";
import { supabase } from "@/integrations/supabase/client";
import { NeedsAttention } from "@/components/features/today/NeedsAttention";

function Metric({ label, value, loading, children }: { label: string; value: string; loading: boolean; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-[var(--content-card-bg)] p-4 dark:border-gray-700">
      <p className="text-sm text-[var(--content-muted-text)]">{label}</p>
      {loading ? (
        <Skeleton className="mt-2 h-8 w-32" />
      ) : (
        <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--content-header-text)]">{value}</p>
      )}
      <p className="mt-1 text-xs text-[var(--content-muted-text)]">{children}</p>
    </div>
  );
}

/**
 * Dashboard - Executive Overview
 *
 * Key metrics, quick actions, and what needs attention across jobs
 */
const Dashboard = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Use auth and React Query hooks
  const user = useUser();
  const { data: profile } = useProfile(user?.id);

  // React Query hooks for organization and proposals
  const { organization: currentOrganization } = useCurrentOrganization(user?.id ?? '', !!user?.id);
  const organizationId = currentOrganization?.id || null;
  const { data: proposals = [], isLoading: proposalsLoading } = useProposals(organizationId || undefined);


  const [showNewProposalDialog, setShowNewProposalDialog] = useState(false);
  const [showExpiryModal, setShowExpiryModal] = useState(false);
  const [showWelcomeOverlay, setShowWelcomeOverlay] = useState(false);
  const [trialStatus, setTrialStatus] = useState<{
    daysRemaining: number;
    trialEnd: string | null;
    hasPaymentMethod: boolean;
    inGracePeriod: boolean;
    graceDaysRemaining: number;
  } | null>(null);
  const [cachedProfile, setCachedProfile] = useState<any>(() => {
    // Read from localStorage cache (same as sidebar)
    try {
      const stored = localStorage.getItem('sidebar_cached_profile');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  // Update cache when profile loads (sidebar already does this, but just in case)
  useEffect(() => {
    if (profile && profile.id && JSON.stringify(profile) !== JSON.stringify(cachedProfile)) {
      setCachedProfile(profile);
      localStorage.setItem('sidebar_cached_profile', JSON.stringify(profile));
    }
  }, [profile, cachedProfile]);

  // Handle welcome overlay for new users
  useEffect(() => {
    const welcome = searchParams.get('welcome');
    if (welcome === 'true') {
      // Remove welcome param from URL immediately
      setSearchParams({});
      // Show the welcome overlay
      setShowWelcomeOverlay(true);
      // Auto-dismiss after 3 seconds
      const timer = setTimeout(() => {
        setShowWelcomeOverlay(false);
      }, 3000);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [searchParams, setSearchParams]);

  // Fetch trial status from subscription
  useEffect(() => {
    const fetchTrialStatus = async () => {
      if (!organizationId) {
        setTrialStatus(null);
        return;
      }

      try {
        const { data: subscription } = await supabase
          .from('subscriptions')
          .select('stripe_subscription_status, trial_end, has_payment_method')
          .eq('organization_id', organizationId)
          .single() as { data: { stripe_subscription_status: string | null; trial_end: string | null; has_payment_method: boolean | null } | null };

        if (!subscription) {
          setTrialStatus(null);
          return;
        }

        const isTrialing = subscription.stripe_subscription_status?.toLowerCase() === 'trialing';
        const trialEnd = subscription.trial_end;

        if (!isTrialing || !trialEnd) {
          setTrialStatus(null);
          return;
        }

        const now = new Date();
        const trialEndDate = new Date(trialEnd);
        // Use calendar day comparison for consistent day count
        const todayMidnight = new Date(now);
        todayMidnight.setHours(0, 0, 0, 0);
        const trialEndMidnight = new Date(trialEndDate);
        trialEndMidnight.setHours(0, 0, 0, 0);
        const daysRemaining = Math.round((trialEndMidnight.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24));
        const inGracePeriod = daysRemaining < 0;
        const gracePeriodEnd = new Date(trialEndDate.getTime() + (3 * 24 * 60 * 60 * 1000));
        const graceEndMidnight = new Date(gracePeriodEnd);
        graceEndMidnight.setHours(0, 0, 0, 0);
        const graceDaysRemaining = Math.round((graceEndMidnight.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24));

        setTrialStatus({
          daysRemaining: Math.max(0, daysRemaining),
          trialEnd,
          hasPaymentMethod: subscription.has_payment_method || false,
          inGracePeriod,
          graceDaysRemaining: Math.max(0, graceDaysRemaining),
        });
      } catch (error) {
        console.error('Error fetching trial status:', error);
        setTrialStatus(null);
      }
    };

    fetchTrialStatus();
  }, [organizationId]);

  // Always prefer cached data to prevent flashing
  const effectiveProfile = cachedProfile || (profile?.id ? profile : null);

  // React Query automatically fetches proposals - no manual fetching needed!

  // Calculate key metrics
  const metrics = useMemo(() => {
    const now = new Date();
    const thisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);

    // Group proposals by version to avoid counting duplicates
    const proposalGroups = groupProposalsByVersion(proposals);

    // Track when proposal groups were marked as Won using won_at timestamp
    // Use the won version if exists, otherwise use latest version
    const wonProposalGroupsThisMonth = proposalGroups.filter(group => {
      const wonVersion = group.versions.find(v => v.status === 'Won' && v.won_at);
      if (!wonVersion) return false;
      const wonDate = new Date(wonVersion.won_at!);
      return wonDate >= thisMonth;
    });

    const wonProposalGroupsLastMonth = proposalGroups.filter(group => {
      const wonVersion = group.versions.find(v => v.status === 'Won' && v.won_at);
      if (!wonVersion) return false;
      const wonDate = new Date(wonVersion.won_at!);
      return wonDate >= lastMonth && wonDate <= lastMonthEnd;
    });

    const totalRevenue = wonProposalGroupsThisMonth.reduce((sum, group) => {
      const wonVersion = group.versions.find(v => v.status === 'Won');
      return sum + (wonVersion?.total_value || 0);
    }, 0);

    const lastMonthRevenue = wonProposalGroupsLastMonth.reduce((sum, group) => {
      const wonVersion = group.versions.find(v => v.status === 'Won');
      return sum + (wonVersion?.total_value || 0);
    }, 0);

    const activeProposals = proposalGroups.filter(group =>
      group.versions.some(v => ['Submitted'].includes(v.status || ''))
    ).length;

    return {
      totalRevenue,
      lastMonthRevenue,
      activeProposals,
    };
  }, [proposals]);

  const formatCurrency = useCallback((amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(amount);
  }, []);

  return (
    <PageContent>
      {/* Welcome Overlay for New Users */}
      {showWelcomeOverlay && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm animate-in fade-in duration-300"
          onClick={() => setShowWelcomeOverlay(false)}
        >
          <div className="bg-white dark:bg-gray-800 rounded-2xl p-8 mx-4 max-w-md w-full text-center shadow-2xl animate-in zoom-in-95 duration-300">
            <div className="w-20 h-20 bg-gradient-to-br from-green-400 to-emerald-500 rounded-full flex items-center justify-center mx-auto mb-6">
              <svg className="w-10 h-10 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
              Welcome to Qwohter!
            </h2>
            <p className="text-gray-600 dark:text-gray-300 mb-4">
              Your 14-day free trial has started.
            </p>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Enjoy full access to all features!
            </p>
          </div>
        </div>
      )}

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold text-[var(--content-header-text)]">
          Hello, {effectiveProfile?.full_name || user?.email?.split('@')[0] || 'User'}
        </h1>
        <div className="flex gap-2">
          <Button onClick={() => setShowNewProposalDialog(true)} className="bg-coral hover:bg-coral-dark text-white text-[14px]">
            <Plus className="h-4 w-4" />
            New proposal
          </Button>
          <Button variant="outline" className="text-[14px]" onClick={() => navigate('/task-board')}>New task</Button>
          <Button variant="outline" className="text-[14px]" onClick={() => navigate('/forms/new')}>New form</Button>
        </div>
      </div>

      <div className="space-y-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Metric label="Revenue this month" loading={proposalsLoading} value={formatCurrency(metrics.totalRevenue)}>
            {metrics.lastMonthRevenue > 0 ? (
              <span className={metrics.totalRevenue >= metrics.lastMonthRevenue ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>
                {metrics.totalRevenue > metrics.lastMonthRevenue ? '+' : ''}
                {(((metrics.totalRevenue - metrics.lastMonthRevenue) / metrics.lastMonthRevenue) * 100).toFixed(1)}% vs last month
              </span>
            ) : (
              'No revenue last month'
            )}
          </Metric>
          <Metric label="Active proposals" loading={proposalsLoading} value={String(metrics.activeProposals)}>
            Submitted, awaiting a decision
          </Metric>
        </div>

        <NeedsAttention organizationId={organizationId ?? undefined} />

      </div>

      {/* Create Proposal Dialog */}
      <CreateProposalDialog
        open={showNewProposalDialog}
        onOpenChange={setShowNewProposalDialog}
        onCreateProposal={async (data: ProposalInitialData) => {
          // Errors propagate so the dialog stays open and shows them.
          const { createProposal } = await import('@/services/proposalsService');
          const proposal = await createProposal({
            form_id: data.formId,
            project_name: data.projectName,
            status: 'Draft',
          });
          navigate(`/proposals/${proposal.id}/edit`);
        }}
      />

      {/* Trial Expiry Modal - 3-day warning */}
      {trialStatus && (
        <TrialExpiryModal
          daysRemaining={trialStatus.daysRemaining}
          open={showExpiryModal}
          onClose={() => setShowExpiryModal(false)}
          metrics={{
            proposalsCreated: proposals.length,
            totalRevenue: metrics.totalRevenue,
            teamMembers: 1,
          }}
        />
      )}
    </PageContent>
  );
};

export default Dashboard;
