// What to do with the database's answer to a send or a signature, including no answer at all.
import { CHANGED, NOT_SENT, sendRefusal } from './send.ts';

export const CANCELLED = 'The earlier link was cancelled and nothing new was sent.';
export const MAYBE_SENT = "We couldn't confirm whether this was sent. Check the Sent list before trying again.";
export const MAYBE_RESENT = "The earlier link was cancelled, but we couldn't confirm the new one. Check the Sent list before trying again.";
export const MAYBE_CANCELLED = "Nothing new was sent, and we couldn't confirm whether the earlier link still works. Check the Sent list before trying again.";
export const MAYBE_SIGNED = "We couldn't confirm that your signature was saved. Please open your link again to check before you sign again.";
export const NEWER = 'A newer link was sent to this customer while this one was being made. Check the Sent list.';

export interface DbError { message: string; code?: string }
export interface Link { token_id: string; access_token: string; is_new: boolean }
export interface Details { name: string | null; company: string | null }

/** The transaction certainly did not commit. No code, a gateway's code or a dropped connection proves nothing. */
export const refusedByDatabase = (e: DbError | null): boolean => /^(?!08|57P|40003)[0-9A-Z]{5}$/.test(e?.code ?? '');

export interface SendIO {
  /** Is the document being sent still the newest? */
  isNewest(): Promise<boolean>;
  record(): Promise<{ data: Link[] | null; error: DbError | null }>;
  /** The link saved with this request's own PDF, or null when none can be seen. */
  findByPdf(): Promise<Link | null>;
  details(tokenId: string): Promise<Details>;
  /** Revokes the link only if it is still open, in one step. */
  cancel(tokenId: string): Promise<{ cancelled: boolean; error: DbError | null }>;
  dropPdf(): Promise<void>;
}

type Refusal = { status: number; error: string };

/**
 * Records a send. The database returns an open link for the same document and address even if the customer's name or
 * company was corrected, and both are part of the contract, so such a link is cancelled and recorded again.
 * Only a link in `known`, those open when the request began, is cancelled: a slow send must not undo a later correction.
 * Overlapping corrections end with one open link: each recording either finds the other's link or makes the only one.
 */
export async function recordSend(io: SendIO, client: Details, known: ReadonlySet<string>): Promise<{ link: Link } | Refusal> {
  let cancelled = false;
  const refuse = async ({ status, error }: Refusal): Promise<Refusal> => {
    await io.dropPdf();
    return { status, error: !cancelled ? error : `${CANCELLED} ${error === NOT_SENT ? 'Try again.' : error}` };
  };
  const failed = { status: 502, error: NOT_SENT };
  for (let attempt = 0; attempt < 6; attempt++) {
    const newest = await io.isNewest().catch(() => null);
    if (newest === null) return refuse(failed);
    if (!newest) return refuse({ status: 409, error: CHANGED });

    const { data, error } = await io.record();
    let link = data?.[0];
    if (!link) {
      console.error('[send-quote] send not recorded', error?.code, error?.message);
      if (refusedByDatabase(error)) return refuse(sendRefusal(error!.message));
      // Finding it proves it was saved. Not finding it proves nothing, so the PDF stays.
      link = (await io.findByPdf()) ?? undefined;
      if (!link) return { status: 502, error: cancelled ? MAYBE_RESENT : MAYBE_SENT };
    }
    if (link.is_new) return { link };

    const was = await io.details(link.token_id).catch(() => null);
    if (!was) return refuse(failed);
    if (was.name === client.name && was.company === client.company) {
      await io.dropPdf();
      return { link };
    }
    // No CANCELLED here, even after a cancel: the customer has a working link.
    if (!known.has(link.token_id)) {
      await io.dropPdf();
      return { status: 409, error: NEWER };
    }
    const result = await io.cancel(link.token_id);
    if (result.error) {
      console.error('[send-quote] earlier link not cancelled', result.error.code, result.error.message);
      if (refusedByDatabase(result.error)) return refuse(failed);
      await io.dropPdf();
      return { status: 502, error: MAYBE_CANCELLED };
    }
    // Not cancelled: signed, or replaced by another send. Recording again says which.
    cancelled ||= result.cancelled;
  }
  return refuse(failed);
}

export interface SignIO {
  accept(): Promise<{ data: string | null; error: DbError | null }>;
  isSaved(): Promise<boolean>;
  dropPdf(): Promise<void>;
}

const LOOKS = 6;

/** 'ok', accept_quote_signature's own refusal, 'failed' (certainly not saved) or 'unknown'. */
export async function settleSignature(io: SignIO): Promise<string> {
  const { data, error } = await io.accept();
  if (data === 'ok') return 'ok';
  if (data || refusedByDatabase(error)) {
    if (error) console.error('[submit-signature] signature not accepted', error.code, error.message);
    await io.dropPdf();
    return data || 'failed';
  }
  console.error('[submit-signature] no answer to a signature', error?.code, error?.message);
  // It can be saved just after its answer is lost, and 'unknown' means nobody is ever emailed.
  for (let look = 1; ; look++) {
    if (await io.isSaved()) return 'ok';
    if (look === LOOKS) return 'unknown';
    await new Promise((r) => setTimeout(r, 1000));
  }
}
