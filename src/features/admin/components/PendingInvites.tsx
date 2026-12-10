/** Super admin: signup invites sent but not used or revoked yet. */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { supabase } from '@/integrations/supabase/client';
import { toUserMessage } from '@/lib/userMessage';

export const PENDING_INVITES_KEY = ['admin-pending-invites'];

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export function PendingInvites() {
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState<string | null>(null);

  const { data: invites = [], isLoading, error } = useQuery({
    queryKey: PENDING_INVITES_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('signup_invites')
        .select('id, token, email, created_at, expires_at, email_sent_at, email_error')
        .eq('is_used', false)
        .is('revoked_at', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase
        .from('signup_invites')
        .update({ revoked_at: new Date().toISOString(), revoked_by_user_id: user?.id ?? null })
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: PENDING_INVITES_KEY }),
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not revoke the invite'),
  });

  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/create-account?appinvite=${token}`);
      setCopied(token);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      toast.error('Failed to copy');
    }
  };

  const now = Date.now();

  return (
    <section className="mt-8">
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Not used yet</h2>
      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
        {error ? (
          <p className="p-4 text-sm text-red-600">{error instanceof Error ? toUserMessage(error.message) : 'Could not load invites.'}</p>
        ) : isLoading ? (
          <p className="p-4 text-sm text-gray-500 dark:text-gray-400">Loading…</p>
        ) : invites.length === 0 ? (
          <p className="p-4 text-sm text-gray-500 dark:text-gray-400">Every invite sent has been used.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left dark:border-gray-700">
                {['Email', 'Sent', 'Expires', 'Email', ''].map((h, i) => (
                  <th key={i} className="px-4 py-2 font-medium text-gray-500 dark:text-gray-400">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {invites.map((inv) => {
                const expired = new Date(inv.expires_at).getTime() < now;
                return (
                  <tr key={inv.id} className="border-b border-gray-100 last:border-0 dark:border-gray-700/50">
                    <td className="px-4 py-2 text-gray-900 dark:text-white">{inv.email}</td>
                    <td className="px-4 py-2 tabular-nums text-gray-600 dark:text-gray-300">{day(inv.created_at)}</td>
                    <td className={`px-4 py-2 tabular-nums ${expired ? 'text-red-600' : 'text-gray-600 dark:text-gray-300'}`}>
                      {expired ? `Expired ${day(inv.expires_at)}` : day(inv.expires_at)}
                    </td>
                    <td className="px-4 py-2 text-gray-600 dark:text-gray-300">
                      {inv.email_error ? <span className="text-red-600" title={inv.email_error}>Failed</span> : inv.email_sent_at ? 'Sent' : 'Not sent'}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-2">
                        {!expired && (
                          <Button type="button" variant="outline" size="sm" onClick={() => copy(inv.token)} aria-label={`Copy link for ${inv.email}`}>
                            {copied === inv.token ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                          </Button>
                        )}
                        <Button type="button" variant="outline" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate(inv.id)}>
                          Revoke
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
