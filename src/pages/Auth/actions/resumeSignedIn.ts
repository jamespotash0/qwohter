// A signed-in user with no org on the auth page (back from Google, or a lost tab): place them.
import type { User } from '@supabase/supabase-js';
import type { QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { queryKeys } from '@/lib/queryClient';
import { stripeService } from '@/services/stripeService';

export type ResumeResult = 'joined' | 'organization' | 'no-invite';

export async function resumeSignedIn(user: User, hasName: boolean, queryClient: QueryClient): Promise<ResumeResult> {
  if (!hasName) {
    // Google supplies the name, so there's no name step to show.
    const meta = user.user_metadata ?? {};
    const fullName: string = [meta.full_name, meta.name, user.email?.split('@')[0]].find(Boolean) ?? '';
    await supabase.from('profiles').upsert(
      { id: user.id, email: user.email, full_name: fullName, updated_at: new Date().toISOString() } as any,
      { onConflict: 'id' },
    );
    // The profile was cached at sign-in without the name; the dashboard greeting reads that cache.
    queryClient.invalidateQueries({ queryKey: queryKeys.user.all });
  }

  // Team invite for this email: join that org.
  const { data: joined } = await (supabase.rpc as any)('auto_join_pending_invite', {
    p_user_id: user.id,
    p_user_email: user.email,
  });
  if (joined?.joined || joined?.already_member) {
    if (joined.joined) {
      stripeService.syncSeatCount(joined.organization_id, 'add').catch((err: unknown) =>
        console.error('Seat sync error after invite join:', err),
      );
    }
    queryClient.invalidateQueries({ queryKey: queryKeys.organization.all });
    queryClient.invalidateQueries({ queryKey: queryKeys.user.all });
    return 'joined';
  }

  // Signup invite link opened in this tab, or one sent to this email: go make the org. The server checks again there.
  if (sessionStorage.getItem('pendingSignupInviteToken')) return 'organization';
  const { data: hasInvite } = await (supabase.rpc as any)('has_pending_signup_invite');
  return hasInvite ? 'organization' : 'no-invite';
}
