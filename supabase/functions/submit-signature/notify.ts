// The emails after a signature. The signature already stands, so nothing here throws.
import { type Person, attachmentFor, creatorEmail, signedEmails, signedRecipients } from '../_shared/signing/signed-email.ts';

// deno-lint-ignore no-explicit-any
type Client = any;
interface Signed {
  supabase: Client; resendApiKey: string | undefined; organizationId: string; sentBy: string | null; createdBy: string | null;
  proposalNumber: string | null; projectName: string | null; signerName: string; signerEmail: string;
  pdfUrl: string;
  /** The bytes that were stored. */
  pdf: Uint8Array;
}

/** One failed email must not stop the next. */
async function sendEmail(resendApiKey: string, email: object): Promise<void> {
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { 'Authorization': `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(email),
    });
    if (!res.ok) console.error('[submit-signature] Email refused:', res.status, await res.text());
  } catch (e) {
    console.error('[submit-signature] Email sending failed:', e);
  }
}

async function recipients({ supabase, organizationId, sentBy, createdBy, signerEmail }: Signed) {
  const read = async (what: string, query: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    try {
      const { data, error } = await query;
      if (error) console.error(`[submit-signature] Could not read ${what}:`, error.message);
      return error ? null : data;
    } catch (e) {
      console.error(`[submit-signature] Could not read ${what}:`, e);
      return null;
    }
  };
  const person = async (id: string | null) => (id ? await read('a profile', supabase.from('profiles').select('id, email, full_name').eq('id', id).maybeSingle()) as Person | null : null);
  const sender = await person(sentBy);
  const creator = createdBy && createdBy === sentBy ? sender : await person(createdBy);
  const prefs = createdBy ? await read('preferences', supabase.from('notification_preferences').select('email_enabled, email_on_signature_signed')
    .eq('user_id', createdBy).eq('organization_id', organizationId).maybeSingle()) as { email_enabled: boolean | null; email_on_signature_signed: boolean | null } | null : null;
  if (!sender?.email && !creator?.email) console.error('[submit-signature] No dealer address for the signed email');
  return signedRecipients({
    customerEmail: signerEmail, sender, creator, creatorWantsEmail: prefs?.email_enabled !== false && prefs?.email_on_signature_signed !== false,
  });
}

// Only names the customer's copy, so a failed lookup costs the name, never an email.
async function orgName({ supabase, organizationId }: Signed): Promise<string> {
  try {
    const { data } = await supabase.from('organizations').select('name').eq('id', organizationId).maybeSingle();
    return data?.name ?? '';
  } catch {
    return '';
  }
}

export async function notifySigned(s: Signed): Promise<void> {
  if (!s.resendApiKey) return;
  try {
    // A failed lookup costs the dealer's email, never the customer's copy.
    const to = await recipients(s).catch((e) => {
      console.error('[submit-signature] Recipients not found:', e);
      return { dealerEmail: null, creator: null };
    });
    const org = await orgName(s);
    const common = { proposalNumber: s.proposalNumber, signerName: s.signerName, pdfUrl: s.pdfUrl, attachment: attachmentFor(s.proposalNumber, s.pdf) };
    for (const email of signedEmails({ ...common, dealerEmail: to.dealerEmail, customerEmail: s.signerEmail, projectName: s.projectName ?? '', organizationName: org })) await sendEmail(s.resendApiKey, email);
    if (to.creator) await sendEmail(s.resendApiKey, creatorEmail({ ...common, to: to.creator.email, name: to.creator.name, signerEmail: s.signerEmail }));
  } catch (e) {
    console.error('[submit-signature] Emails not built:', e);
  }
}
