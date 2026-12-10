// Stops runaway AI use before a model is called: a per-person hourly cap and a per-company monthly spend cap.

// deno-lint-ignore no-explicit-any
type Client = any;

/** Model calls one person may make in an hour; a busy hour of real work stays well under it. */
export const CALLS_PER_HOUR = 120;
/** Monthly spend per active seat before AI pauses for the company. Drafts already drop to the cheaper model at $2. */
export const CAP_PER_SEAT_USD = 10;

const monthStart = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString(); };

/** A message for the person when they're over a limit, else null. hourly: false for uploads, which run many calls at once. */
export async function aiLimit(admin: Client, orgId: string, userId: string, opts: { hourly?: boolean } = {}): Promise<string | null> {
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
  const [calls, spend, seats] = await Promise.all([
    opts.hourly === false ? { count: 0 } : admin.from('proposal_ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', hourAgo),
    admin.from('proposal_ai_spend_monthly').select('cost_usd').eq('organization_id', orgId).eq('month', monthStart()).maybeSingle(),
    admin.from('memberships').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('status', 'Active'),
  ]);
  // A failed check never blocks work; the next request checks again.
  if ((calls.count ?? 0) >= CALLS_PER_HOUR) return "You've used the AI a lot in the last hour. Give it a few minutes and try again.";
  if (Number(spend.data?.cost_usd ?? 0) >= CAP_PER_SEAT_USD * Math.max(1, seats.count ?? 1)) {
    return "Your company has reached this month's AI limit. It resets on the 1st; contact support if you need more before then.";
  }
  return null;
}
