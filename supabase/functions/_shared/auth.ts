// The caller's role in an organization, or null unless they are an Active member there.
// deno-lint-ignore no-explicit-any
export async function activeRole(client: any, userId: string, organizationId: string): Promise<string | null> {
  const { data } = await client.from('memberships').select('role')
    .eq('organization_id', organizationId).eq('user_id', userId).eq('status', 'Active').maybeSingle();
  return data?.role ?? null;
}

export const isAdminRole = (role: string | null) => role === 'Owner' || role === 'Admin';

/** Only the platform itself (cron, other edge functions) holds the service role key. */
export function isServiceCaller(authorization: string | null, serviceKey: string | undefined): boolean {
  return !!serviceKey && authorization === `Bearer ${serviceKey}`;
}
