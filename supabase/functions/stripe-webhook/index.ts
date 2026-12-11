//@ts-ignore
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
//@ts-ignore
import Stripe from 'https://esm.sh/stripe@14.14.0?target=deno';
//@ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';
import { liveStripeKey } from '../_shared/billing/seats.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, Stripe-Signature',
};

//@ts-ignore
serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    // Never the test key: a missing live key must fail, not process live events in test mode.
    //@ts-ignore
    const stripeKey = liveStripeKey((name) => Deno.env.get(name));
    //@ts-ignore
    const stripe = new Stripe(stripeKey, {
      apiVersion: '2023-10-16',
      httpClient: Stripe.createFetchHttpClient(),
    });

    // Create crypto provider for Web Crypto API (required for Deno)
    const cryptoProvider = Stripe.createSubtleCryptoProvider();

    //@ts-ignore
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    //@ts-ignore
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const signature = req.headers.get('Stripe-Signature');
    // @ts-ignore
    // Use production webhook secret first, fallback to CLI secret for local dev
    const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET') || Deno.env.get('STRIPE_CLI_WEBHOOK_SECRET');

    // Get raw body for signature verification
    const body = await req.text();

    // Verify webhook signature using async method with crypto provider
    let event: Stripe.Event;
    try {
      event = await stripe.webhooks.constructEventAsync(
        body,
        signature!,
        webhookSecret,
        undefined,
        cryptoProvider
      );
    } catch (err) {
      console.error('Webhook signature verification failed:', err.message);
      return new Response(
        JSON.stringify({ error: 'Webhook signature verification failed' }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      );
    }

    console.log('Webhook event type:', event.type, 'event.id:', event.id);

    // Idempotency: skip already-processed events (Stripe retries on timeout)
    const { data: existingEvent } = await supabase
      .from('stripe_webhook_events')
      .select('id')
      .eq('stripe_event_id', event.id)
      .maybeSingle();

    if (existingEvent) {
      console.log('Skipping already-processed event:', event.id);
      return new Response(
        JSON.stringify({ received: true, duplicate: true }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Mark event as processing (insert before handling to prevent concurrent duplicates)
    await supabase
      .from('stripe_webhook_events')
      .insert({ stripe_event_id: event.id, event_type: event.type });

    // ------------------------------------------------------------------
    // Period-sync helpers
    //
    // Webhook payloads are rendered at the endpoint's Stripe API version
    // (currently 2025-09-30.clover), where `current_period_start/end` were
    // removed from the Subscription object and `invoice.subscription` was
    // removed from the Invoice object. Reading those fields off
    // `event.data.object` yields `undefined`, so the renewal handlers below
    // never advanced the billing period.
    //
    // This `stripe` client is pinned to apiVersion 2023-10-16, so any value
    // we *retrieve* through it comes back in the old top-level shape. We
    // therefore never trust the event payload for period data — we retrieve.
    // ------------------------------------------------------------------
    const periodToISO = (ts: number | undefined | null): string | null => {
      if (!ts) return null;
      const d = new Date(ts * 1000);
      return isNaN(d.getTime()) ? null : d.toISOString();
    };

    // Retrieve a subscription via the pinned client and return its (old-shape)
    // period + status. Returns null if the retrieve fails.
    const fetchPeriodFromStripe = async (
      subscriptionId: string
    ): Promise<{ current_period_start: string | null; current_period_end: string | null; status: string } | null> => {
      try {
        const sub = await stripe.subscriptions.retrieve(subscriptionId);
        return {
          current_period_start: periodToISO(sub.current_period_start),
          current_period_end: periodToISO(sub.current_period_end),
          status: sub.status,
        };
      } catch (err) {
        console.error('[fetchPeriodFromStripe] retrieve failed:', subscriptionId, err);
        return null;
      }
    };

    // On a renewal invoice, advance the stored billing period. Re-retrieves the
    // invoice through the pinned client so `subscription`/`billing_reason` are
    // present even when the webhook payload omits them.
    const syncRenewalPeriodFromInvoice = async (invoiceId: string): Promise<void> => {
      try {
        const fullInvoice = await stripe.invoices.retrieve(invoiceId);
        const subId = fullInvoice.subscription as string | null;
        if (!subId || fullInvoice.billing_reason !== 'subscription_cycle') {
          console.log('[syncRenewalPeriod] not a renewal invoice:', invoiceId, fullInvoice.billing_reason);
          return;
        }
        const period = await fetchPeriodFromStripe(subId);
        if (!period?.current_period_start || !period?.current_period_end) {
          console.warn('[syncRenewalPeriod] no period returned for subscription:', subId);
          return;
        }
        await supabase
          .from('subscriptions')
          .update({
            current_period_start: period.current_period_start,
            current_period_end: period.current_period_end,
            stripe_subscription_status: period.status.charAt(0).toUpperCase() + period.status.slice(1),
            is_active: ['active', 'trialing'].includes(period.status),
            updated_at: new Date().toISOString(),
          })
          .eq('stripe_subscription_id', subId);
        console.log('[syncRenewalPeriod] advanced billing period for renewal:', subId);
      } catch (err) {
        console.error('[syncRenewalPeriod] failed for invoice:', invoiceId, err);
      }
    };

    // Handle different event types
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;

        // Get organization and plan IDs from metadata
        const organizationId = session.metadata?.organization_id;
        const planId = session.metadata?.plan_id;
        const stripeCustomerId = session.customer as string;
        const stripeSubscriptionId = session.subscription as string;

        if (!organizationId || !planId) {
          console.error('Missing metadata:', session.metadata);
          break;
        }

        // Fetch the subscription from Stripe to get billing period and interval
        let currentPeriodStart = null;
        let currentPeriodEnd = null;
        let cancelAtPeriodEnd = false;
        let subscriptionStatus = 'Active';
        let billingInterval = 'Monthly';

        // Get quantity (number of seats)
        let quantity = 1; // Default to 1 seat

        if (stripeSubscriptionId) {
          try {
            const stripeSubscription = await stripe.subscriptions.retrieve(stripeSubscriptionId);

            // Safely convert Unix timestamps to ISO strings
            if (stripeSubscription.current_period_start) {
              const startDate = new Date(stripeSubscription.current_period_start * 1000);
              currentPeriodStart = isNaN(startDate.getTime()) ? null : startDate.toISOString();
            }
            if (stripeSubscription.current_period_end) {
              const endDate = new Date(stripeSubscription.current_period_end * 1000);
              currentPeriodEnd = isNaN(endDate.getTime()) ? null : endDate.toISOString();
            }
            cancelAtPeriodEnd = stripeSubscription.cancel_at_period_end || false;

            // Stripe statuses are: trialing, active, incomplete, incomplete_expired, past_due, canceled, or unpaid
            // Capitalize first letter for database storage
            subscriptionStatus = stripeSubscription.status.charAt(0).toUpperCase() + stripeSubscription.status.slice(1);

            // Get billing interval from the subscription items
            const interval = stripeSubscription.items.data[0]?.price?.recurring?.interval;
            billingInterval = interval === 'year' ? 'Yearly' : 'Monthly';

            // Get quantity (number of seats) from the subscription item
            quantity = stripeSubscription.items.data[0]?.quantity || 1;

            console.log('Retrieved subscription details:', { currentPeriodStart, currentPeriodEnd, subscriptionStatus, billingInterval, quantity });
          } catch (err) {
            console.error('Failed to retrieve Stripe subscription:', err);
          }
        }

        // Check if subscription already exists
        const { data: existingSubscription } = await supabase
          .from('subscriptions')
          .select('id')
          .eq('organization_id', organizationId)
          .single();

        if (existingSubscription) {
          // Update existing subscription
          await supabase
            .from('subscriptions')
            .update({
              stripe_customer_id: stripeCustomerId,
              stripe_subscription_id: stripeSubscriptionId,
              stripe_subscription_status: subscriptionStatus,
              current_period_start: currentPeriodStart,
              current_period_end: currentPeriodEnd,
              cancel_at_period_end: cancelAtPeriodEnd,
              billing_interval: billingInterval,
              number_of_active_users: quantity,
              is_active: true,
              plan_id: planId,
              updated_at: new Date().toISOString(),
            })
            .eq('id', existingSubscription.id);

          console.log('Updated existing subscription:', existingSubscription.id, 'with quantity:', quantity);
        } else {
          // Create new subscription
          await supabase
            .from('subscriptions')
            .insert({
              organization_id: organizationId,
              plan_id: planId,
              stripe_customer_id: stripeCustomerId,
              stripe_subscription_id: stripeSubscriptionId,
              stripe_subscription_status: subscriptionStatus,
              billing_interval: billingInterval,
              number_of_active_users: quantity,
              current_period_start: currentPeriodStart,
              current_period_end: currentPeriodEnd,
              cancel_at_period_end: cancelAtPeriodEnd,
              is_active: true,
            });

          console.log('Created new subscription for org:', organizationId, 'with number of users:', quantity);
        }

        // A checkout trial counts too, so the next checkout can't start another one.
        if (subscriptionStatus === 'Trialing') {
          await supabase.from('organizations').update({ has_used_trial: true }).eq('id', organizationId);
        }

        break;
      }

      case 'customer.subscription.updated': {
        const subscription = event.data.object as Stripe.Subscription;
        const stripeSubscriptionId = subscription.id;
        const status = subscription.status;
        const displayStatus = status.charAt(0).toUpperCase() + status.slice(1);

        // Get customer payment methods
        const paymentMethods = await stripe.paymentMethods.list({
          customer: subscription.customer as string,
          type: 'card',
        });
        const hasPaymentMethod = paymentMethods.data.length > 0;

        // Safely convert Unix timestamps to ISO strings
        const safeToISOString = (unixTimestamp: number | undefined | null): string | null => {
          if (!unixTimestamp) return null;
          const date = new Date(unixTimestamp * 1000);
          return isNaN(date.getTime()) ? null : date.toISOString();
        };

        // Build update object, only including date fields if they have valid values
        // This prevents overwriting existing data with null.
        // Period dates are absent from clover (2025+) webhook payloads, so retrieve
        // them via the pinned client rather than reading the event object.
        const period = await fetchPeriodFromStripe(stripeSubscriptionId);
        const currentPeriodStartISO = period?.current_period_start ?? null;
        const currentPeriodEndISO = period?.current_period_end ?? null;
        const trialStartISO = safeToISOString(subscription.trial_start);
        const trialEndISO = safeToISOString(subscription.trial_end);

        // Determine is_active with grace period awareness
        let isActive = ['active', 'trialing'].includes(status);

        // Grace period: keep is_active=true during trial or payment grace periods
        if (!isActive && ['incomplete', 'incomplete_expired', 'past_due'].includes(status)) {
          // Trial grace period (3 days after trial expires)
          // Stripe transitions trialing → incomplete → incomplete_expired when trial ends without payment
          const trialEnd = subscription.trial_end;
          if (trialEnd) {
            const trialEndDate = new Date(trialEnd * 1000);
            const trialGracePeriodEnd = new Date(trialEndDate.getTime() + (3 * 24 * 60 * 60 * 1000));
            if (new Date() <= trialGracePeriodEnd) {
              isActive = true;
              console.log('Trial grace period active until', trialGracePeriodEnd.toISOString());
            }
          }

          // Payment failure grace, only for a card we can retry.
          if (!isActive && hasPaymentMethod) {
            const { data: graceSub } = await supabase
              .from('subscriptions')
              .select('grace_period_end')
              .eq('stripe_subscription_id', stripeSubscriptionId)
              .single();

            if (graceSub?.grace_period_end && new Date(graceSub.grace_period_end) > new Date()) {
              isActive = true;
              console.log('Payment grace period active until', graceSub.grace_period_end);
            }
          }
        }

        const updateData: Record<string, any> = {
          stripe_subscription_status: displayStatus,
          has_payment_method: hasPaymentMethod,
          cancel_at_period_end: subscription.cancel_at_period_end || false,
          is_active: isActive,
          updated_at: new Date().toISOString(),
        };

        // The customer portal allows plan switches, so follow the price: plan and monthly/yearly.
        const price = subscription.items.data[0]?.price;
        if (price) {
          updateData.billing_interval = price.recurring?.interval === 'year' ? 'Yearly' : 'Monthly';
          const { data: plan } = await supabase.from('subscription_plans').select('id')
            .or(`stripe_price_id_monthly.eq.${price.id},stripe_price_id_yearly.eq.${price.id}`).maybeSingle();
          if (plan) updateData.plan_id = plan.id;
        }

        // Only update date fields if they have valid values (don't overwrite with null)
        if (currentPeriodStartISO) updateData.current_period_start = currentPeriodStartISO;
        if (currentPeriodEndISO) updateData.current_period_end = currentPeriodEndISO;
        if (trialStartISO) updateData.trial_start = trialStartISO;
        if (trialEndISO) updateData.trial_end = trialEndISO;

        // Update subscription status and billing period
        await supabase
          .from('subscriptions')
          .update(updateData)
          .eq('stripe_subscription_id', stripeSubscriptionId);

        console.log('Updated subscription status:', stripeSubscriptionId, displayStatus, 'hasPayment:', hasPaymentMethod);
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;
        const stripeSubscriptionId = subscription.id;

        // Sync period dates from Stripe (they advance even on failed payment)
        const deletedSafeToISO = (ts: number | undefined | null): string | null => {
          if (!ts) return null;
          const d = new Date(ts * 1000);
          return isNaN(d.getTime()) ? null : d.toISOString();
        };
        const deletedPeriodStartISO = deletedSafeToISO(subscription.current_period_start);
        const deletedPeriodEndISO = deletedSafeToISO(subscription.current_period_end);

        // Check if there's an active grace period already set
        const { data: deletedSub } = await supabase
          .from('subscriptions')
          .select('grace_period_end, has_payment_method')
          .eq('stripe_subscription_id', stripeSubscriptionId)
          .single();

        const deletedNow = new Date();
        let deletedGracePeriodEnd = deletedSub?.grace_period_end ? new Date(deletedSub.grace_period_end) : null;

        // Race condition: if payment_failed hasn't set grace_period_end yet,
        // detect payment-failure cancellation from Stripe's cancellation reason
        const isPaymentFailureCancellation =
          (subscription as any).cancellation_details?.reason === 'payment_failed';

        if (!deletedGracePeriodEnd && isPaymentFailureCancellation && deletedSub?.has_payment_method) {
          // From the cancellation, not current_period_end — Stripe has already
          // advanced that past the unpaid period.
          deletedGracePeriodEnd = new Date(deletedNow.getTime() + (7 * 24 * 60 * 60 * 1000));
          console.log('Setting grace period from deleted handler (race):', deletedGracePeriodEnd.toISOString());
        }

        const deletedInGracePeriod = deletedGracePeriodEnd && deletedGracePeriodEnd > deletedNow;

        // Base update: always sync period dates
        const deletedBaseUpdate: Record<string, any> = {
          stripe_subscription_status: 'Canceled',
          updated_at: deletedNow.toISOString(),
        };
        if (deletedPeriodStartISO) deletedBaseUpdate.current_period_start = deletedPeriodStartISO;
        if (deletedPeriodEndISO) deletedBaseUpdate.current_period_end = deletedPeriodEndISO;

        if (deletedInGracePeriod) {
          // Grace period active - update status but keep access
          await supabase
            .from('subscriptions')
            .update({
              ...deletedBaseUpdate,
              grace_period_end: deletedGracePeriodEnd!.toISOString(),
              access_blocked_reason: 'Payment failed',
            })
            .eq('stripe_subscription_id', stripeSubscriptionId);

          console.log('Subscription canceled but grace period active until:', deletedGracePeriodEnd!.toISOString());
        } else {
          // Voluntary cancellation or grace expired - block immediately
          await supabase
            .from('subscriptions')
            .update({
              ...deletedBaseUpdate,
              is_active: false,
              access_blocked: true,
              access_blocked_reason: 'Subscription canceled',
              grace_period_end: null,
            })
            .eq('stripe_subscription_id', stripeSubscriptionId);

          console.log('Canceled subscription:', stripeSubscriptionId);
        }
        break;
      }

      case 'invoice.payment_succeeded': {
        const invoice = event.data.object as Stripe.Invoice;
        console.log('Payment succeeded for invoice:', invoice.id);

        // Advance the billing period on subscription renewals. (invoice.paid
        // handles the same case; both fire on renewal and the update is
        // idempotent, so this is resilient to either event being missed.)
        await syncRenewalPeriodFromInvoice(invoice.id);

        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        const stripeCustomerId = invoice.customer as string;

        // Fetch current subscription to get period end and check grace
        const { data: failedSub } = await supabase
          .from('subscriptions')
          .select('current_period_end, grace_period_end, stripe_subscription_id, has_payment_method')
          .eq('stripe_customer_id', stripeCustomerId)
          .single();

        // Sync period dates from Stripe subscription (they advance even on failed payment)
        const failedUpdateData: Record<string, any> = {
          access_blocked_reason: 'Payment failed',
          updated_at: new Date().toISOString(),
        };

        if (failedSub?.stripe_subscription_id) {
          try {
            const failedStripeSubscription = await stripe.subscriptions.retrieve(failedSub.stripe_subscription_id);
            if (failedStripeSubscription.current_period_start) {
              failedUpdateData.current_period_start = new Date(failedStripeSubscription.current_period_start * 1000).toISOString();
            }
            if (failedStripeSubscription.current_period_end) {
              failedUpdateData.current_period_end = new Date(failedStripeSubscription.current_period_end * 1000).toISOString();
            }
          } catch (err) {
            console.error('Failed to fetch subscription for period sync:', err);
          }
        }

        // Anchored on the failure, not current_period_end: Stripe advances that
        // to the next period when the renewal invoice is created, which turned
        // 7 days into ~5 weeks.
        const failedGracePeriodEnd = new Date(Date.now() + (7 * 24 * 60 * 60 * 1000));

        // A trial that never converted fails its first invoice with no card to
        // retry, so no payment grace. The 3-day trial grace still applies.
        if (!failedSub?.has_payment_method) {
          failedUpdateData.grace_period_end = null;
          failedUpdateData.access_blocked_reason = 'No payment method';

          await supabase
            .from('subscriptions')
            .update(failedUpdateData)
            .eq('stripe_customer_id', stripeCustomerId);

          console.log('Payment failed with no payment method on file, no grace period:', stripeCustomerId);
          break;
        }

        // Only set grace_period_end if not already set (don't extend on retries)
        if (!failedSub?.grace_period_end) {
          failedUpdateData.grace_period_end = failedGracePeriodEnd.toISOString();
        }

        await supabase
          .from('subscriptions')
          .update(failedUpdateData)
          .eq('stripe_customer_id', stripeCustomerId);

        console.log('Payment failed for customer:', stripeCustomerId, 'grace period until:', failedGracePeriodEnd.toISOString());
        break;
      }

      case 'customer.subscription.created': {
        const subscription = event.data.object as Stripe.Subscription;
        const stripeSubscriptionId = subscription.id;
        const stripeCustomerId = subscription.customer as string;
        const organizationId = subscription.metadata?.organization_id;
        const planId = subscription.metadata?.plan_id;

        if (!organizationId || !planId) {
          console.error('Missing metadata on subscription.created:', subscription.metadata);
          break;
        }

        const { data: existing } = await supabase
          .from('subscriptions')
          .select('id')
          .eq('organization_id', organizationId)
          .single();

        // Safely convert Unix timestamps to ISO strings
        const toISO = (ts: number | undefined | null): string | null => {
          if (!ts) return null;
          const d = new Date(ts * 1000);
          return isNaN(d.getTime()) ? null : d.toISOString();
        };

        const createdDateFields: Record<string, string> = {};
        // Period dates are absent from clover (2025+) webhook payloads; retrieve them.
        const createdPeriod = await fetchPeriodFromStripe(stripeSubscriptionId);
        const periodStart = createdPeriod?.current_period_start ?? null;
        const periodEnd = createdPeriod?.current_period_end ?? null;
        const trialStart = toISO(subscription.trial_start);
        const trialEnd = toISO(subscription.trial_end);
        if (periodStart) createdDateFields.current_period_start = periodStart;
        if (periodEnd) createdDateFields.current_period_end = periodEnd;
        if (trialStart) createdDateFields.trial_start = trialStart;
        if (trialEnd) createdDateFields.trial_end = trialEnd;

        if (existing) {
          await supabase
            .from('subscriptions')
            .update({
              stripe_subscription_id: stripeSubscriptionId,
              stripe_customer_id: stripeCustomerId,
              stripe_subscription_status: subscription.status.charAt(0).toUpperCase() + subscription.status.slice(1),
              is_active: ['active', 'trialing'].includes(subscription.status),
              updated_at: new Date().toISOString(),
              ...createdDateFields,
            })
            .eq('id', existing.id);
        } else {
          await supabase
            .from('subscriptions')
            .insert({
              organization_id: organizationId,
              plan_id: planId,
              stripe_customer_id: stripeCustomerId,
              stripe_subscription_id: stripeSubscriptionId,
              stripe_subscription_status: subscription.status.charAt(0).toUpperCase() + subscription.status.slice(1),
              is_active: ['active', 'trialing'].includes(subscription.status),
              ...createdDateFields,
            });
        }

        console.log('Subscription created:', stripeSubscriptionId);
        break;
      }

      case 'customer.subscription.trial_will_end': {
        const subscription = event.data.object as Stripe.Subscription;
        console.log('Trial ending soon for subscription:', subscription.id);
        // Stripe handles sending trial-ending emails directly
        break;
      }

      case 'invoice.finalized': {
        const invoice = event.data.object as Stripe.Invoice;
        console.log('Invoice finalized:', invoice.id);
        break;
      }

      case 'invoice.paid': {
        const invoice = event.data.object as Stripe.Invoice;

        // Restore access if it was blocked due to payment failure
        if (invoice.customer) {
          await supabase
            .from('subscriptions')
            .update({
              access_blocked: false,
              access_blocked_reason: null,
              grace_period_end: null,
              updated_at: new Date().toISOString(),
            })
            .eq('stripe_customer_id', invoice.customer as string)
            .eq('access_blocked_reason', 'Payment failed');
        }

        // Advance billing period dates on actual subscription renewals only.
        // The helper re-retrieves the invoice via the pinned client to recover
        // `subscription` and `billing_reason`, which are absent from clover
        // (2025+) webhook payloads, then skips prorations/non-renewals.
        await syncRenewalPeriodFromInvoice(invoice.id);

        console.log('Invoice paid:', invoice.id);
        break;
      }

      case 'payment_intent.succeeded': {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        console.log('Payment succeeded:', paymentIntent.id);
        break;
      }

      case 'payment_intent.payment_failed': {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        console.log('Payment failed:', paymentIntent.id);
        break;
      }

      case 'charge.succeeded': {
        const charge = event.data.object as Stripe.Charge;
        console.log('Charge succeeded:', charge.id);
        break;
      }

      case 'charge.failed': {
        const charge = event.data.object as Stripe.Charge;
        console.log('Charge failed:', charge.id);
        break;
      }

      case 'charge.refunded': {
        const charge = event.data.object as Stripe.Charge;
        console.log('Charge refunded:', charge.id);
        break;
      }

      case 'payment_method.attached': {
        const paymentMethod = event.data.object as Stripe.PaymentMethod;
        const customerId = paymentMethod.customer as string;

        // Mark that customer has payment method
        await supabase
          .from('subscriptions')
          .update({
            has_payment_method: true,
            updated_at: new Date().toISOString(),
          })
          .eq('stripe_customer_id', customerId);

        console.log('Payment method attached for customer:', customerId);
        break;
      }

      case 'setup_intent.succeeded': {
        // Customer Portal uses SetupIntents to add payment methods
        const setupIntent = event.data.object as Stripe.SetupIntent;
        const customerId = setupIntent.customer as string;

        if (customerId) {
          // Mark that customer has payment method
          await supabase
            .from('subscriptions')
            .update({
              has_payment_method: true,
              updated_at: new Date().toISOString(),
            })
            .eq('stripe_customer_id', customerId);

          console.log('SetupIntent succeeded - payment method added for customer:', customerId);
        }
        break;
      }

      case 'payment_method.detached': {
        const paymentMethod = event.data.object as Stripe.PaymentMethod;
        const customerId = paymentMethod.customer as string;

        // Check if customer has any remaining payment methods
        const paymentMethods = await stripe.paymentMethods.list({
          customer: customerId,
          type: 'card',
        });
        const hasPaymentMethod = paymentMethods.data.length > 0;

        await supabase
          .from('subscriptions')
          .update({
            has_payment_method: hasPaymentMethod,
            updated_at: new Date().toISOString(),
          })
          .eq('stripe_customer_id', customerId);

        console.log('Payment method detached for customer:', customerId, 'remaining:', hasPaymentMethod);
        break;
      }

      default:
        console.log('Unhandled event type:', event.type);
    }

    return new Response(
      JSON.stringify({ received: true }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );

  } catch (error) {
    console.error('Webhook error:', error);
    return new Response(
      JSON.stringify({ error: error.message }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );
  }
});
