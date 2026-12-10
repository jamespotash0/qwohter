// The email that carries a signing link.

/**
 * Escape HTML special characters to prevent XSS/injection
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// One plain address: no spaces, lists or "Name <address>" forms.
const EMAIL = /^[^\s@<>()",;:\\]+@[^\s@<>()",;:\\]+\.[^\s@<>()",;:\\.]{2,}$/;
export const isEmail = (v: string) => v.length <= 254 && EMAIL.test(v);

/** Subjects are plain text on one line: HTML escapes would show, and a line break could add headers. */
export const subjectLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * Send signing request email
 */
export async function sendSigningEmail(params: {
  resendApiKey: string;
  to: string;
  clientName: string | undefined;
  proposalNumber: string;
  projectName: string;
  organizationName: string;
  signingUrl: string;
  customSubject?: string;
  customBody?: string;
  /** Plain text, used as it is. Legacy subjects are HTML-escaped, so "&" reads "&amp;" in them. */
  subject?: string;
  signal?: AbortSignal;
}): Promise<void> {
  const {
    resendApiKey,
    to,
    clientName,
    proposalNumber,
    projectName,
    organizationName,
    signingUrl,
    customSubject,
    customBody,
  } = params;

  console.log(`[sendSigningEmail] Sending to: ${to}`);

  const displayName = clientName || 'there';

  // Email appears from the organization, reply goes to Qwohter
  // Quoted, and stripped of what could end the name or add an address.
  const fromAddress = `"${fromName(organizationName)} via Qwohter" <noreply@qwohter.com>`;

  // Use custom subject or default (escape HTML in custom subject)
  const subject = subjectLine(params.subject ?? '') || (customSubject
    ? escapeHtml(customSubject)
    : `Please sign: ${escapeHtml(proposalNumber)} - ${escapeHtml(projectName)}`);

  // Convert custom body to HTML (escape HTML to prevent injection, then replace newlines)
  const bodyHtml = customBody
    ? escapeHtml(customBody).split('\n').map(line => `<p style="margin: 0 0 12px 0;">${line || '&nbsp;'}</p>`).join('')
    : `
      <p>Hi ${escapeHtml(displayName)},</p>

      <p><strong>${escapeHtml(organizationName)}</strong> has sent you a proposal for your review and signature.</p>

      <div style="background: #f5f5f5; padding: 16px; border-radius: 8px; margin: 24px 0;">
        <p style="margin: 0 0 8px 0;"><strong>Proposal:</strong> ${escapeHtml(proposalNumber)}</p>
        <p style="margin: 0;"><strong>Project:</strong> ${escapeHtml(projectName)}</p>
      </div>

      <p>Please review the proposal and sign electronically by clicking the button below:</p>
    `;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: params.signal,
    headers: {
      'Authorization': `Bearer ${resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromAddress,
      to: [to],
      subject,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #1a1a1a;">Signature Requested</h2>

          ${bodyHtml}

          <a href="${signingUrl}" style="display: inline-block; background: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: 600; margin: 16px 0;">
            Review & Sign Proposal
          </a>

          <p style="color: #666; font-size: 14px; margin-top: 32px;">
            If the button doesn't work, copy and paste this link into your browser:<br/>
            <a href="${signingUrl}" style="color: #2563eb;">${signingUrl}</a>
          </p>

          <hr style="border: none; border-top: 1px solid #e5e5e5; margin: 32px 0;" />

          <p style="color: #999; font-size: 12px;">
            This is an automated message from Qwohter. If you have questions about this proposal,
            please contact ${escapeHtml(organizationName)} directly.
          </p>
        </div>
      `,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    console.error('[sendSigningEmail] Failed:', error);
    throw new Error('Failed to send signing email');
  }

  console.log('[sendSigningEmail] Email sent successfully');
}

export const fromName = (name: string) => (name || 'Qwohter').replace(/["\\<>\r\n,;]/g, '').trim().slice(0, 80) || 'Qwohter';
