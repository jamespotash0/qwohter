//@ts-ignore
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
//@ts-ignore
import Stripe from 'https://esm.sh/stripe@14.14.0?target=deno';
//@ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3';
import { activeMembers, seatsFor } from '../_shared/billing/seats.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
//@ts-ignore
serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    //@ts-ignore
    const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY') || '', {
      apiVersion: '2023-10-16',
    });
    //@ts-ignore
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    //@ts-ignore
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

    // Verify authentication
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized - missing auth token' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Extract token from "Bearer <token>"
    const token = authHeader.replace('Bearer ', '');

    // Use service role client to verify the JWT token
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user) {
      console.error('Auth error:', authError);
      return new Response(
        JSON.stringify({ error: 'Unauthorized - invalid token' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Parse request body
    const { organizationId, planId, priceId, successUrl, cancelUrl, skipTrial } = await req.json();

    console.log('Creating checkout session:', { organizationId, planId, priceId, userId: user.id });

    // Validate inputs
    if (!organizationId || !planId || !priceId) {
      return new Response(
        JSON.stringify({ error: 'Missing required parameters' }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      );
    }

    // Use service role client for database operations (bypasses RLS for efficiency)
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Verify user has Admin/Owner permissions for this organization
    const { data: membership } = await supabase
      .from('memberships')
      .select('role')
      .eq('organization_id', organizationId)
      .eq('user_id', user.id)
      .eq('status', 'Active') //membership_status
      .single();

    if (!membership || !['Owner', 'Admin'].includes(membership.role)) {
      return new Response(
        JSON.stringify({ error: 'Forbidden - Admin or Owner permissions required' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Price, seats and trial are decided here, not by the browser: the price must belong to the
    // active plan named, seats are the real member count, and a trial is given once per org.
    const [{ data: plan }, { data: orgTrial }, members] = await Promise.all([
      supabase.from('subscription_plans').select('stripe_price_id_monthly, stripe_price_id_yearly, is_active').eq('id', planId).maybeSingle(),
      supabase.from('organizations').select('has_used_trial').eq('id', organizationId).single(),
      activeMembers(supabase, organizationId),
    ]);
    if (!plan?.is_active || ![plan.stripe_price_id_monthly, plan.stripe_price_id_yearly].includes(priceId)) {
      return new Response(
        JSON.stringify({ error: 'That price is not part of an available plan.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    const seats = seatsFor(members);
    const withTrial = !skipTrial && !orgTrial?.has_used_trial;

    // Stripe redirects only back to our own site (or localhost in development).
    const frontendUrl = Deno.env.get('FRONTEND_URL') || 'https://www.qwohter.com';
    const ours = (url?: string) => {
      try {
        const o = new URL(url ?? '').origin;
        return o === new URL(frontendUrl).origin || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
      } catch { return false; }
    };

    // Check if organization already has a Stripe customer
    const { data: existingSubscription } = await supabase
      .from('subscriptions')
      .select('stripe_customer_id')
      .eq('organization_id', organizationId)
      .single();

    let customerId = existingSubscription?.stripe_customer_id;

    // Create customer if it doesn't exist
    if (!customerId) {
      // Get organization details
      const { data: org } = await supabase
        .from('organizations')
        .select('name')
        .eq('id', organizationId)
        .single();

      const customer = await stripe.customers.create({
        metadata: {
          organization_id: organizationId,
        },
        name: org?.name || 'Unknown Organization',
      });

      customerId = customer.id;
      console.log('Created new Stripe customer:', customerId);
    }
    
    // Create Checkout Session with per-user quantity
    // Idempotency key prevents duplicate sessions from double-clicks (30s window)
    const idempotencyKey = `checkout-${organizationId}-${planId}-${Math.floor(Date.now() / 30000)}`;
    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      line_items: [
        {
          price: priceId,
          quantity: seats,
        },
      ],
      mode: 'subscription',
      //@ts-ignore
      success_url: ours(successUrl) ? successUrl : `${frontendUrl}/settings?tab=billing&success=true`,
      //@ts-ignore
      cancel_url: ours(cancelUrl) ? cancelUrl : `${frontendUrl}/subscription`,
      metadata: {
        organization_id: organizationId,
        plan_id: planId,
      },
      subscription_data: {
        ...(withTrial ? { trial_period_days: 14 } : {}),
        metadata: {
          organization_id: organizationId,
          plan_id: planId,
        },
      },
      allow_promotion_codes: true,
    }, {
      idempotencyKey,
    });

    console.log('Created checkout session:', session.id);

    return new Response(
      JSON.stringify({
        sessionId: session.id,
        url: session.url
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      }
    );
  } catch (error) {
    console.error('Error creating checkout session:', error);
    return new Response(
      JSON.stringify({
        error: 'Failed to create checkout session'
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );
  }
});
