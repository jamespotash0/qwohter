// The signup invite email: Qwohter welcoming the person who will set up their company.
// Tables and inline styles only; Gmail and Outlook drop most of <style>.

const CORAL = '#EE6C4D';
const CREAM = '#F7F2E9';
const CHARCOAL = '#2A2828';
const MUTED = '#5E5753';
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

const STEPS: [string, string][] = [
  ['Create your login', 'With Google or your email. Takes a minute.'],
  ['Name your company', 'You’ll be its owner, with admin access to everything.'],
  ['Bring in your team', 'Invite your estimators and project managers when you’re ready.'],
];

interface InviteEmail {
  signupUrl: string;
  email: string;
  /** Public site the logo is served from; never localhost, the recipient's mail app can't reach it. */
  assetOrigin: string;
  expiresAt?: string | null;
}

export function signupInviteEmail({ signupUrl, email, assetOrigin, expiresAt }: InviteEmail) {
  const url = escapeHtml(signupUrl);
  const expires = expiresAt
    ? new Date(expiresAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })
    : null;
  const linkNote = expires ? `This link is yours, works once, and expires ${expires}.` : 'This link is yours and works once.';

  const steps = STEPS.map(([title, body], i) => `
    <tr>
      <td valign="top" width="36" style="padding:0 0 ${i === STEPS.length - 1 ? 0 : 20}px 0;">
        <div style="width:26px;height:26px;border-radius:13px;background:${CORAL};color:#ffffff;font:700 13px/26px ${SANS};text-align:center;">${i + 1}</div>
      </td>
      <td valign="top" style="padding:2px 0 ${i === STEPS.length - 1 ? 0 : 20}px 0;font-family:${SANS};">
        <div style="font-size:15px;font-weight:600;color:${CHARCOAL};line-height:22px;">${title}</div>
        <div style="font-size:14px;color:${MUTED};line-height:21px;">${body}</div>
      </td>
    </tr>`).join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>You're invited to Qwohter</title>
<style>@media (max-width:480px){.card{padding:28px 24px !important}.title{font-size:26px !important;line-height:33px !important}}</style>
</head>
<body style="margin:0;padding:0;background:${CREAM};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Set up your company's Qwohter account. It takes a few minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};">
  <tr><td align="center" style="padding:48px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
      <tr><td style="padding:0 8px 24px 8px;">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td valign="middle"><img src="${assetOrigin}/apple-touch-icon.png" width="40" height="40" alt="" style="display:block;border:0;border-radius:10px;"></td>
          <td valign="middle" style="padding-left:12px;font:400 24px/1 ${SERIF};color:${CHARCOAL};letter-spacing:-0.01em;">Qwohter</td>
        </tr></table>
      </td></tr>
      <tr><td class="card" style="background:#ffffff;border:1px solid #EADFD0;border-radius:16px;padding:40px;">
        <h1 class="title" style="margin:0 0 16px 0;font:400 30px/38px ${SERIF};color:${CHARCOAL};letter-spacing:-0.02em;">Let&rsquo;s set up your company on Qwohter</h1>
        <p style="margin:0 0 32px 0;font:400 16px/26px ${SANS};color:${CHARCOAL};">You&rsquo;ve been invited to start your company&rsquo;s account. Qwohter turns a manufacturer&rsquo;s quote into a priced, checked proposal for your client, then follows the job once you win&nbsp;it.</p>
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="border-radius:10px;background:${CORAL};">
            <a href="${url}" style="display:inline-block;padding:16px 32px;font:700 19px/1 ${SANS};color:#ffffff;text-decoration:none;border-radius:10px;">Set up your account</a>
          </td>
        </tr></table>
        <p style="margin:16px 0 0 0;font:400 13px/20px ${SANS};color:${MUTED};">${linkNote}</p>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:40px;background:${CREAM};border-radius:12px;">
          <tr><td style="padding:24px;">
            <h2 style="margin:0 0 20px 0;font:400 19px/24px ${SERIF};color:${CHARCOAL};">What happens next</h2>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${steps}</table>
          </td></tr>
        </table>

        <p style="margin:32px 0 0 0;font:400 13px/20px ${SANS};color:${MUTED};">Button not working? Paste this into your browser:<br><a href="${url}" style="color:${CHARCOAL};word-break:break-all;">${url}</a></p>
      </td></tr>
      <tr><td style="padding:24px 8px 0 8px;font:400 12px/19px ${SANS};color:${MUTED};text-align:center;">
        Sent to ${escapeHtml(email)}. Didn&rsquo;t expect this? You can ignore it; nothing happens unless the link is used.
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

  const text = `Let's set up your company on Qwohter

You've been invited to start your company's account. Qwohter turns a manufacturer's quote into a priced, checked proposal for your client, then follows the job once you win it.

Set up your account: ${signupUrl}
${linkNote}

What happens next
${STEPS.map(([t, b], i) => `${i + 1}. ${t}: ${b}`).join('\n')}

Sent to ${email}. Didn't expect this? You can ignore it; nothing happens unless the link is used.`;

  return { subject: "You're invited to set up Qwohter for your company", html, text };
}
