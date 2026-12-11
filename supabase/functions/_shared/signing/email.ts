// The email that carries a signing link.

import { details, emailHtml, escapeHtml, p } from '../email/layout.ts';

export { escapeHtml };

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

  // The dealer's own message, escaped, one paragraph per line.
  const message = customBody
    ? escapeHtml(customBody).split('\n').map(line => p(line || '&nbsp;')).join('')
    : p(`Hi ${escapeHtml(displayName)},`) + p(`${escapeHtml(organizationName)} sent you a proposal to review and sign.`);
  const html = emailHtml({
    title: 'Review and sign your proposal',
    preheader: `${organizationName} sent you ${proposalNumber || 'a proposal'} to sign.`,
    sender: organizationName || undefined,
    body: message + details([['Proposal', proposalNumber], ['Project', projectName]]),
    button: { label: 'Review and sign', url: signingUrl },
    footer: `Sent for ${escapeHtml(organizationName || 'your contractor')} through Qwohter. Questions about this proposal? Contact them directly.`,
  });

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
      html,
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
