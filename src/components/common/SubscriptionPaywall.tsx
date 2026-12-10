import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Check, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSignOut, useUser } from '@/auth';
import { useQueryClient } from '@tanstack/react-query';
import { useRealtimeSubscription } from '@/lib/realtimeSubscriptions';
import { useSubscriptionStatus } from '@/hooks/queries/useSubscription';
import { useCurrentOrganization } from '@/hooks/queries/useOrganization';
import { supabase } from '@/integrations/supabase/client';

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
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-gradient-to-br from-[#FFFEFA] via-[#FFF9F7] to-[#FFE8E3]">
        <Loader2 className="w-16 h-16 animate-spin text-coral" />
        {isProvisioning && (
          <p
            className="text-2xl font-medium text-[#171717]/70"
            style={{ fontFamily: 'Urbanist, sans-serif' }}
          >
            Setting up your account...
          </p>
        )}
      </div>
    );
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

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--overlay-scrim)] p-4">
        {/* Pricing Card Modal */}
        <div className="w-full max-w-md overflow-hidden rounded-[var(--radius-overlay)] border border-[var(--line)] bg-[var(--content-bg)] shadow-[var(--overlay-shadow)]">
          {/* Header section */}
          <div className="px-8 pt-8 pb-6 text-center border-b border-[var(--line)]">
            <h1
              className="text-2xl font-bold text-[var(--content-header-text)] mb-1"
            >
              Pro Plan
            </h1>
            <p
              className="text-sm text-[var(--content-muted-text)]"
            >
              Built for growing teams
            </p>
          </div>

          {/* Pricing section */}
          <div className="px-8 py-6 bg-[var(--accent-cream)]">
            <div className="flex items-end justify-center gap-1.5">
              <span
                className="text-4xl font-bold text-[var(--brand-coral)]"
              >
                $20
              </span>
              <span
                className="text-[var(--content-muted-text)] mb-1.5 text-sm"
              >
                per user / month
              </span>
            </div>
          </div>

          {/* Features section */}
          <div className="px-8 py-6">
            <div className="grid grid-cols-2 gap-3">
              {PLAN_FEATURES.map((feature, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-[var(--brand-coral)] flex-shrink-0" />
                  <span
                    className="text-sm text-[var(--content-muted-text)]"
                  >
                    {feature}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Action section */}
          <div className="px-8 pb-8 pt-2">
            <div className="flex items-center gap-3">
              <Button
                onClick={handleLogout}
                disabled={isLoggingOut}
                variant="outline"
                className="flex-1 h-12 rounded-full border-[var(--line)] text-[var(--content-muted-text)] hover:text-[var(--content-header-text)] hover:bg-[var(--accent-cream)] font-medium text-sm"
              >
                {isLoggingOut ? 'Signing out...' : 'Sign Out'}
              </Button>

              {isOwner ? (
                <Button
                  onClick={() => navigate('/settings?tab=billing')}
                  className="flex-1 h-12 rounded-full bg-coral hover:bg-coral-dark text-white font-semibold text-sm"
                >
                  {blockKind === 'payment'
                    ? 'Update Payment'
                    : blockKind === 'never-subscribed'
                      ? 'Subscribe'
                      : 'Manage Plan'}
                </Button>
              ) : (
                <div
                  className="flex-1 h-12 rounded-full bg-[var(--accent-cream)] flex items-center justify-center text-[var(--content-muted-text)] text-sm font-medium"
                >
                  Contact admin
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Has access - render children
  return <>{children}</>;
};
