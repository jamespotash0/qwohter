// Seat billing: what Stripe should charge for, counted from who is actually active.

/** The live key, never the test one: a missing secret must stop billing, not quietly bill in test mode. */
export function liveStripeKey(get: (name: string) => string | undefined): string {
  const key = get('STRIPE_SECRET_KEY');
  if (!key) throw new Error('STRIPE_SECRET_KEY is not set.');
  return key;
}

/** Stripe never goes below one seat: the owner is always billed. */
export const seatsFor = (activeMembers: number | null | undefined) => Math.max(1, activeMembers ?? 0);

/** Only the platform itself (cron, with the service role key) may run a sync for every company. */
export function isServiceCaller(authorization: string | null, serviceKey: string | undefined): boolean {
  return !!serviceKey && authorization === `Bearer ${serviceKey}`;
}

// deno-lint-ignore no-explicit-any
export async function activeMembers(admin: any, organizationId: string): Promise<number> {
  const { count, error } = await admin.from('memberships').select('id', { count: 'exact', head: true })
    .eq('organization_id', organizationId).eq('status', 'Active');
  if (error) throw new Error(`Could not count members: ${error.message}`);
  return count ?? 0;
}
