// The emails after a signature, with the signed PDF attached: the download link in them stops working after 7 days.
import { escapeHtml, subjectLine } from './email.ts';
import { details, emailHtml, p } from '../email/layout.ts';

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export interface Attachment { filename: string; content: string }
export interface SignedEmail { from: string; to: string[]; subject: string; html: string; attachments?: Attachment[] }

export function pdfName(proposalNumber: string | null): string {
  const safe = (proposalNumber ?? '').replace(/[^\w .-]/g, '').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 80);
  return `${safe || 'Proposal'} signed.pdf`;
}

/** In pieces, because spreading a whole file into one call overflows the stack. Multiples of 3 encode without padding. */
function base64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 24_576) parts.push(btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + 24_576) as unknown as number[])));
  return parts.join('');
}

/** Null when the file is too large to email. Pass the bytes that were stored, so the copy matches the file on record. */
export const attachmentFor = (proposalNumber: string | null, pdf: Uint8Array): Attachment | null =>
  (pdf.length > MAX_ATTACHMENT_BYTES ? null : { filename: pdfName(proposalNumber), content: base64(pdf) });

export interface Person { id: string; email: string | null; full_name: string | null }

/** One email per person: the customer's copy, the dealer's to whoever sent it (else the creator), and the creator's own. */
export function signedRecipients({ customerEmail, sender, creator, creatorWantsEmail }: {
  customerEmail: string; sender: Person | null; creator: Person | null; creatorWantsEmail: boolean;
}): { dealerEmail: string | null; creator: { email: string; name: string | null } | null } {
  const address = (p: Person | null) => p?.email?.trim() || null;
  const taken = new Set([customerEmail.trim().toLowerCase()]);
  const claim = (email: string | null) => {
    if (!email || taken.has(email.toLowerCase())) return null;
    taken.add(email.toLowerCase());
    return email;
  };
  const dealerEmail = claim(address(sender) ?? address(creator));
  const own = creatorWantsEmail ? claim(address(creator)) : null;
  return { dealerEmail, creator: own ? { email: own, name: creator!.full_name } : null };
}

interface Input {
  /** Null when nobody at the dealer can be reached, or they are the customer. */
  dealerEmail: string | null; customerEmail: string; proposalNumber: string | null; projectName: string; signerName: string;
  /** '' when no link could be made. */
  pdfUrl: string; attachment: Attachment | null;
  /** The dealer, named at the top of the customer's copy. */
  organizationName?: string;
}

/** Resend request bodies: the dealer's, then the customer's. */
export function signedEmails({ dealerEmail, customerEmail, proposalNumber, projectName, signerName, pdfUrl, attachment, organizationName }: Input): SignedEmail[] {
  const number = escapeHtml(proposalNumber ?? ''), signer = escapeHtml(signerName);
  const copy = attachment ? 'The signed PDF is attached to this email.'
    : pdfUrl ? 'The signed PDF is too large to attach. Please download and save it: the button works for 7 days.'
    : 'The signed PDF is too large to attach.';
  const html = (intro: string) => `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; line-height: 1.6; color: #333; margin: 0; padding: 0; }
          .container { max-width: 600px; margin: 0 auto; }
          .header { background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: white; padding: 40px 30px; text-align: center; }
          .content { background-color: #ffffff; padding: 40px 30px; }
          .success-icon { font-size: 48px; margin-bottom: 15px; }
          .button { display: inline-block; background-color: #10b981; color: white !important; text-decoration: none; padding: 14px 40px; border-radius: 6px; font-weight: bold; font-size: 16px; margin: 20px 0; }
          .info-box { background-color: #f0fdf4; border-left: 4px solid #10b981; padding: 15px; margin: 20px 0; border-radius: 4px; }
          .footer { background-color: #f8f9fa; padding: 30px; text-align: center; font-size: 14px; color: #6c757d; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <div class="success-icon">✓</div>
            <h1 style="margin: 0;">Proposal Signed!</h1>
          </div>

          <div class="content">
            <p>${intro}</p>

            <div class="info-box">
              <p style="margin: 0;"><strong>Proposal:</strong> ${number}</p>
              <p style="margin: 5px 0 0 0;"><strong>Project:</strong> ${escapeHtml(projectName) || 'N/A'}</p>
            </div>

            <p>${copy}</p>
${pdfUrl ? `
            <div style="text-align: center; margin: 30px 0;">
              <a href="${pdfUrl}" class="button" style="color: white !important;">Download Signed PDF</a>
            </div>
` : ''}          </div>

          <div class="footer">
            <p>This is an automated notification from Qwohter.</p>
            <p style="font-size: 12px; color: #adb5bd;">© ${new Date().getFullYear()} Qwohter. All rights reserved.</p>
          </div>
        </div>
      </body>
    </html>
  `;
  const common = { from: 'Qwohter <notifications@qwohter.com>', ...(attachment && { attachments: [attachment] }) };
  return [
    ...(dealerEmail ? [{ ...common, to: [dealerEmail], subject: subjectLine(`✓ Proposal ${proposalNumber ?? ''} Signed by ${signerName}`), html: html(`Great news! <strong>${signer}</strong> has signed the proposal.`) }] : []),
    { ...common, to: [customerEmail], subject: subjectLine(`Your Signed Proposal - ${proposalNumber ?? ''}`), html: emailHtml({
      title: 'Your signed proposal',
      preheader: 'Your copy of the signed proposal, for your records.',
      sender: organizationName || undefined,
      body: p('Thanks for signing. Here is your copy for your records.') + details([['Proposal', proposalNumber ?? ''], ['Project', projectName]]) + p(copy),
      ...(pdfUrl && { button: { label: 'Download signed PDF', url: pdfUrl } }),
      footer: `Sent for ${escapeHtml(organizationName || 'your contractor')} through Qwohter. Questions about this proposal? Contact them directly.`,
    }) },
  ];
}

/** The proposal's creator, when someone else sent it. */
export function creatorEmail({ to, name, signerName, signerEmail, proposalNumber, pdfUrl, attachment }: {
  to: string; name: string | null; signerName: string; signerEmail: string; proposalNumber: string | null; pdfUrl: string; attachment: Attachment | null;
}): SignedEmail {
  return {
    from: 'Qwohter Notifications <notifications@qwohter.com>',
    to: [to],
    subject: subjectLine(`${signerName.trim()} signed ${(proposalNumber ?? 'your proposal').trim()}!`),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #10b981; color: white; padding: 24px; text-align: center;">
          <h1 style="margin: 0; font-size: 20px;">Document Signed!</h1>
        </div>
        <div style="padding: 24px;">
          <p>Hi ${escapeHtml(name || 'there')},</p>
          <p>Great news! <strong>${escapeHtml(signerName)}</strong> (${escapeHtml(signerEmail)}) has signed your document <strong>${escapeHtml(proposalNumber ?? '')}</strong>.</p>
          ${attachment ? '<p>The signed PDF is attached to this email.</p>' : ''}
          ${pdfUrl ? `<div style="text-align: center; margin: 24px 0;">
            <a href="${pdfUrl}" style="display: inline-block; background: #10b981; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: 600;">View Signed Document</a>
          </div>` : ''}
        </div>
        <div style="background: #f8f9fa; padding: 16px; text-align: center; font-size: 12px; color: #6b7280;">
          <p style="margin: 0;">Sent from <a href="https://www.qwohter.com" style="color: #EE6C4D;">Qwohter</a></p>
          <p style="margin: 8px 0 0 0;"><a href="https://www.qwohter.com/settings?tab=notifications" style="color: #EE6C4D;">Manage preferences</a></p>
        </div>
      </div>
    `,
    ...(attachment && { attachments: [attachment] }),
  };
}
