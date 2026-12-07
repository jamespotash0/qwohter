// The emails after a signature, with the signed PDF attached: the download link in them stops working after 7 days.
import { escapeHtml } from './email.ts';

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

interface Input {
  orgEmail: string; customerEmail: string; proposalNumber: string | null; projectName: string; signerName: string;
  /** '' when no link could be made. */
  pdfUrl: string; attachment: Attachment | null;
}

/** Resend request bodies: the dealer's, then the customer's. */
export function signedEmails({ orgEmail, customerEmail, proposalNumber, projectName, signerName, pdfUrl, attachment }: Input): SignedEmail[] {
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
    { ...common, to: [orgEmail], subject: `✓ Proposal ${number} Signed by ${signer}`, html: html(`Great news! <strong>${signer}</strong> has signed the proposal.`) },
    { ...common, to: [customerEmail], subject: `Your Signed Proposal - ${number}`, html: html('Thank you for signing! You have successfully signed the proposal.') },
  ];
}
