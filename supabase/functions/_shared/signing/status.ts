// Whether a signing link can still be used, and what to tell the customer when it can't.

export type BlockCode = 'already_signed' | 'revoked' | 'expired' | 'closed';
export interface SigningBlock { code: BlockCode; message: string }

// Codes are accept_quote_signature's answers. "Revoked" covers a resend, a cancelled link and a proposal someone else
// signed, so its words fit all three and give none of them away.
const MESSAGES = new Map<string, string>([
  ['already_signed', 'This proposal has already been signed.'],
  ['revoked', 'This link was replaced or cancelled and can no longer be signed. Ask the sender for the latest one.'],
  ['expired', 'This signing link has expired. Ask the sender for a new one.'],
  ['closed', 'This proposal is no longer open for signing. Please contact the sender.'],
]);

export function blocked(code: string): SigningBlock {
  const known = MESSAGES.has(code) ? (code as BlockCode) : 'closed';
  return { code: known, message: MESSAGES.get(known)! };
}

export function signingBlock(token: { status: string | null; expires_at: string | null }, now: Date): SigningBlock | null {
  const status = (token.status ?? '').toLowerCase();
  if (status === 'signed') return blocked('already_signed');
  if (status === 'expired') return blocked('expired');
  if (status !== 'pending' && status !== 'viewed') return blocked('revoked');
  return token.expires_at && new Date(token.expires_at) <= now ? blocked('expired') : null;
}

/** An open link on a quote that was rejected, put on hold or moved back to Draft can't be signed either. */
export const quoteClosed = (proposal: { flow: string | null; status: string | null }): SigningBlock | null =>
  (proposal.flow === 'quote' && proposal.status !== 'Submitted' ? blocked('closed') : null);

/** Anything else is answered exactly like an unknown token. */
export const isSigningToken = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

/** Saves what the clock already says. Only an open link: one signed or replaced meanwhile keeps its own ending. */
// deno-lint-ignore no-explicit-any
export async function markExpired(admin: any, tokenId: string): Promise<void> {
  const { error } = await admin.from('proposal_signing_tokens').update({ status: 'Expired' }).eq('id', tokenId).in('status', ['Pending', 'Viewed']);
  if (error) console.error('[signing] expiry not saved', error.message);
}

/** The number printed on the document: a quote with several variations adds ".2", which the proposal's own number lacks. */
// deno-lint-ignore no-explicit-any
export async function documentNumber(admin: any, renderId: string | null, proposalNumber: string | null): Promise<string | null> {
  if (!renderId) return proposalNumber;
  const { data } = await admin.from('proposal_renders').select('number:view_snapshot->proposal->>number').eq('id', renderId).maybeSingle();
  return data?.number || proposalNumber;
}
