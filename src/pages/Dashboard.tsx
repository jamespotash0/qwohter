import { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { PageContent } from "@/components/common/layout";

import { useCurrentOrganization } from "@/hooks/queries/useOrganization";
import { useProposals } from "@/hooks/queries/useProposals";
import { useUser, useProfile } from "@/auth";
import { groupProposalsByVersion } from "@/utils/proposalVersionGrouping";
import { TrialExpiryModal } from "@/components/trial/TrialExpiryModal";
import { supabase } from "@/integrations/supabase/client";
import { NeedsAttention } from "@/components/features/today/NeedsAttention";
import { AskThread } from "@/components/features/dashboard/AskThread";
import { NeedsYou } from "@/components/features/dashboard/NeedsYou";

/**
 * Dashboard: the assistant first, then what needs the dealer.
 */
const Dashboard = () => {
  const [searchParams, setSearchParams] = useSearchParams();

  // Use auth and React Query hooks
  const user = useUser();
  const { data: profile } = useProfile(user?.id);

  // React Query hooks for organization and proposals
  const { organization: currentOrganization } = useCurrentOrganization(user?.id ?? '', !!user?.id);
  const organizationId = currentOrganization?.id || null;
  const { data: proposals = [] } = useProposals(organizationId || undefined);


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

  // Won revenue this month, for the trial-expiry modal.
  const totalRevenue = useMemo(() => {
    const thisMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    return groupProposalsByVersion(proposals).reduce((sum, group) => {
      const won = group.versions.find(v => v.status === 'Won' && v.won_at);
      return won && new Date(won.won_at!) >= thisMonth ? sum + (won.total_value ?? 0) : sum;
    }, 0);
  }, [proposals]);

  const firstName = ([effectiveProfile?.full_name, user?.email?.split('@')[0]].find(Boolean) ?? '').split(' ')[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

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

      <div className="space-y-12">
        <div className="mx-auto max-w-3xl space-y-4 pt-4">
          <h1 className="text-2xl font-semibold text-[var(--content-header-text)]">
            {greeting}{firstName ? `, ${firstName}` : ''}
          </h1>
          <AskThread orgId={organizationId ?? undefined} />
        </div>

        <NeedsYou orgId={organizationId ?? undefined} proposals={proposals} />

        <NeedsAttention organizationId={organizationId ?? undefined} />
      </div>

      {/* Trial Expiry Modal - 3-day warning */}
      {trialStatus && (
        <TrialExpiryModal
          daysRemaining={trialStatus.daysRemaining}
          open={showExpiryModal}
          onClose={() => setShowExpiryModal(false)}
          metrics={{
            proposalsCreated: proposals.length,
            totalRevenue,
            teamMembers: 1,
          }}
        />
      )}
    </PageContent>
  );
};

export default Dashboard;
