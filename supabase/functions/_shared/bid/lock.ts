// Won or rejected locks a proposal (design §21); mirrors public.proposal_is_locked in the database.
export const LOCKED = 'This proposal is locked (won/rejected).';

export const isBidLocked = (status: string, hasOpenChangeOrder: boolean) =>
  status === 'Rejected' || (status === 'Won' && !hasOpenChangeOrder);

// Checked before any billed model call or write; the DB triggers are the backstop.
// deno-lint-ignore no-explicit-any
export async function bidLocked(admin: any, bid: { id: string; status: string }): Promise<boolean> {
  if (bid.status !== 'Won') return isBidLocked(bid.status, false);
  const { count, error } = await admin.from('change_orders').select('id', { count: 'exact', head: true })
    .eq('proposal_id', bid.id).eq('status', 'open');
  if (error) throw new Error(`Could not check the proposal's change orders: ${error.message}`);
  return isBidLocked(bid.status, (count ?? 0) > 0);
}
