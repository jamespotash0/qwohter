import { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useCurrentOrganization } from "@/hooks/queries/useOrganization";
import { useProposals } from "@/hooks/queries/useProposals";
import { useUser, useProfile } from "@/auth";
import { groupProposalsByVersion } from "@/utils/proposalVersionGrouping";
import { TrialExpiryModal } from "@/components/trial/TrialExpiryModal";
import { supabase } from "@/integrations/supabase/client";
import { AskThread } from "@/components/features/dashboard/AskThread";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Check } from "lucide-react";

/**
 * Dashboard: the assistant, and nothing else.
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
  const effectiveProfile = (cachedProfile?.id === user?.id ? cachedProfile : null) || (profile?.id ? profile : null);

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
  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const subline = [
    "Working the weekend? I've got you.",
    'New week. What are we quoting first?',
    'What are we quoting today?',
    'What are we quoting today?',
    'What are we quoting today?',
    "Let's get a few quotes out before the weekend.",
    "Working the weekend? I've got you.",
  ][now.getDay()] ?? 'What are we quoting today?';

  // The shell scrolls the page; the chat must not, so fill exactly the content area (top bar 3.5rem + shell padding 3rem).
  return (
    <div className="flex h-[calc(100dvh-var(--shell-top)-3rem)] flex-col">
      <Dialog open={showWelcomeOverlay} onOpenChange={setShowWelcomeOverlay}>
        <DialogContent className="max-w-sm text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
            <Check className="h-6 w-6" />
          </div>
          <DialogHeader className="items-center pr-0 text-center">
            <DialogTitle>Welcome to Qwohter</DialogTitle>
            <DialogDescription>Your 14-day free trial has started, with full access to every feature.</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>

      <AskThread orgId={organizationId ?? undefined} greeting={`${greeting}${firstName ? `, ${firstName}` : ''}`} subline={subline} />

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
    </div>
  );
};

export default Dashboard;
