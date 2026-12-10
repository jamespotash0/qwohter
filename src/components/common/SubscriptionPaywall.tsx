import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSignOut, useUser } from '@/auth';
import { useQueryClient } from '@tanstack/react-query';
import { useRealtimeSubscription } from '@/lib/realtimeSubscriptions';
import { useSubscriptionStatus } from '@/hooks/queries/useSubscription';
import { useCurrentOrganization } from '@/hooks/queries/useOrganization';
import { supabase } from '@/integrations/supabase/client';
import { AppLoader } from '@/components/common/AppLoader';
import { AuthButton, authLink } from '@/components/auth/AuthShell';
import { cn } from '@/lib/utils';

interface SubscriptionPaywallProps {
  organizationId: string;
  children: React.ReactNode;
}

/**
 * How long to wait for a just-created org's trial subscription to land before
 * giving up and showing the paywall.
 */
const PROVISIONING_GRACE_MS = 30_000;

const PLAN_FEATURES = [
  'Unlimited proposals',
  'Team collaboration',
  'Analytics & reporting',
  'Priority support',
];

/**
 * Paywall component that checks subscription status using React Query
 * Blocks access if subscription is invalid and shows upgrade prompt
 */
export const SubscriptionPaywall: React.FC<SubscriptionPaywallProps> = ({
  organizationId,
  children,
}) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { mutate: signOut, isPending: isLoggingOut } = useSignOut();
  const user = useUser();

  const { role } = useCurrentOrganization(user?.id || '', !!user?.id);
  const isOwner = role === 'Owner';

  // Immediately after signup the trial subscription row may not exist yet.
  // Wait it out with a setup spinner instead of flashing the paywall.
  const [inProvisioningWindow, setInProvisioningWindow] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setInProvisioningWindow(false), PROVISIONING_GRACE_MS);
    return () => clearTimeout(timer);
  }, []);

  const { data: subscription, isLoading } = useSubscriptionStatus(
    organizationId,
    !!organizationId,
    { pollWhileProvisioning: inProvisioningWindow }
  );

  const isProvisioning = !!subscription?.provisioning && inProvisioningWindow;

  // No subscription row at all: setup was cut off before the trial started. Start it once; the function no-ops if one exists.
  const triedTrial = useRef(false);
  useEffect(() => {
    if (!subscription?.provisioning || !isOwner || triedTrial.current) return;
    triedTrial.current = true;
    supabase.functions
      .invoke('create-trial-subscription', { body: { organizationId, userEmail: user?.email, userName: user?.email } })
      .then(() => queryClient.invalidateQueries({ queryKey: ['subscription', 'status', organizationId] }))
      .catch(() => {});
  }, [subscription?.provisioning, isOwner, organizationId, user?.email, queryClient]);

  useRealtimeSubscription(
    'subscriptions',
    ['subscription', 'status', organizationId],
    { filter: `organization_id=eq.${organizationId}` },
    !!organizationId
  );

  useEffect(() => {
    if (!organizationId || !subscription) return;

    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (
        event?.type === 'updated' &&
        event?.query.queryKey[0] === 'subscription' &&
        event?.query.queryKey[1] === 'status' &&
        event?.query.queryKey[2] === organizationId
      ) {
        const newData = event.query.state.data as typeof subscription;
        const statusChanged = newData?.hasAccess !== subscription?.hasAccess;

        if (statusChanged) {
          if (newData?.hasAccess && !subscription?.hasAccess) {
            // First-time provisioning: the paywall was never shown, so just
            // let the query result through instead of reloading.
            if (subscription?.provisioning) return;
            window.location.reload();
          } else if (!newData?.hasAccess && subscription?.hasAccess) {
            window.location.reload();
          }
        }
      }
    });

    return unsubscribe;
  }, [organizationId, subscription, queryClient]);

  const handleLogout = () => {
    queryClient.clear();
    signOut(undefined, {
      onSuccess: () => {
        navigate('/sign-in', { replace: true });
      }
    });
  };

  // Loading, or waiting on a freshly created org's trial subscription
  if (isLoading || isProvisioning) {
    return <div className="fixed inset-0 z-50"><AppLoader /></div>;
  }

  // Grace period: allow access but show warning banner
  if (subscription?.hasAccess && subscription?.inGracePeriod) {
    const daysText = subscription.graceDaysRemaining === 1
      ? '1 day'
      : `${subscription.graceDaysRemaining} days`;

    return (
      <>
        <div className="sticky top-0 z-40 bg-amber-50 border-b border-amber-200 px-4 py-3">
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0" />
              <p
                className="text-sm text-amber-800 font-medium"
                style={{ fontFamily: 'Urbanist, sans-serif' }}
              >
                Payment failed. Update your payment method within {daysText} to avoid losing access.
              </p>
            </div>
            {isOwner && (
              <Button
                onClick={() => navigate('/settings?tab=billing')}
                size="sm"
                className="rounded-full bg-coral hover:bg-coral-dark text-white text-xs font-semibold flex-shrink-0"
                style={{ fontFamily: 'Urbanist, sans-serif' }}
              >
                Update Payment
              </Button>
            )}
          </div>
        </div>
        {children}
      </>
    );
  }

  // Block access if no subscription
  if (!subscription?.hasAccess) {
    const blockReason = (subscription?.reason ?? '').toLowerCase();
    const reasonMentions = (...needles: string[]) =>
      needles.some(needle => blockReason.includes(needle));

    /**
     * Why access is blocked, which decides what the button offers.
     *
     * An account that never finished setting up is asked to *subscribe*; there
     * is nothing to manage yet, and "Manage Plan" is what made the paywall read
     * as an accusation to somebody ten seconds into a signup.
     */
    const blockKind: 'payment' | 'never-subscribed' | 'lapsed' = reasonMentions(
      'payment',
      'past_due',
      'failed'
    )
      ? 'payment'
      : subscription?.provisioning === true
        ? 'never-subscribed'
        : reasonMentions('trial')
          ? 'never-subscribed'
          : 'lapsed';

    const copy = {
      payment: { title: "Your last payment didn't go through", body: 'Update your payment method to pick up where you left off.', action: 'Update payment' },
      'never-subscribed': { title: 'Choose your plan', body: 'Subscribe to start quoting with your team.', action: 'Subscribe' },
      lapsed: { title: 'Your plan has ended', body: 'Renew to get back to your quotes and jobs.', action: 'Manage plan' },
    }[blockKind];

    // Inline in the page, not a modal: the sidebar stays usable and Settings stays reachable.
    return (
      <section className="mx-auto w-full max-w-sm py-16">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--content-header-text)] text-balance">{copy.title}</h1>
        <p className="mt-2 text-base text-[var(--content-muted-text)]">
          {isOwner ? copy.body : 'Ask your account owner to update the plan.'}
        </p>

        <div className="mt-8 rounded-lg border border-[var(--line)] bg-[var(--content-card-bg)] p-6">
          <div className="flex items-baseline justify-between gap-4">
            <span className="font-medium text-[var(--content-header-text)]">Pro</span>
            <span className="text-sm text-[var(--content-muted-text)]">
              <span className="text-2xl font-semibold tabular-nums text-[var(--content-header-text)]">$20</span> per user / month
            </span>
          </div>
          <ul className="mt-4 space-y-2 border-t border-[var(--line)] pt-4">
            {PLAN_FEATURES.map((feature) => (
              <li key={feature} className="flex items-center gap-2 text-sm text-[var(--content-body-text)]">
                <Check className="h-4 w-4 shrink-0 text-[var(--brand-coral)]" aria-hidden />
                {feature}
              </li>
            ))}
          </ul>
        </div>

        {isOwner && (
          <AuthButton className="mt-6" onClick={() => navigate('/settings?tab=billing')}>{copy.action}</AuthButton>
        )}
        <button type="button" onClick={handleLogout} disabled={isLoggingOut} className={cn(authLink, 'mt-4 block font-normal text-[var(--content-muted-text)] hover:text-[var(--content-header-text)]')}>
          {isLoggingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </section>
    );
  }

  // Has access - render children
  return <>{children}</>;
};
