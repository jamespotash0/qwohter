// Starts the 14-day trial for a new organization. Safe to repeat: the function returns the existing subscription.
import { supabase } from '@/integrations/supabase/client';
import { trackEvent } from '@/lib/analytics';

export async function startTrial(organizationId: string, userEmail?: string | null): Promise<void> {
  const { data, error } = await supabase.functions.invoke('create-trial-subscription', {
    body: { organizationId, userEmail, userName: userEmail },
  });
  if (error || data?.error) {
    // Not fatal: the paywall retries once for an org with no subscription.
    console.error('Trial enrollment failed:', error ?? data?.error);
    return;
  }
  if (data?.success) trackEvent('trial_started');
}
