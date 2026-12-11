// The branded email shell: cream page, one white card, coral button. Tables and inline styles only; Gmail and Outlook drop most of <style>.
// supabase/templates/*.html are the same look, written out by hand for the dashboard.

export const CORAL = '#EE6C4D';
export const CREAM = '#F7F2E9';
export const CHARCOAL = '#2A2828';
export const MUTED = '#5E5753';
const LINE = '#EADFD0';
export const SERIF = "Georgia, 'Times New Roman', serif";
export const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
// The bare domain redirects, and some mail apps won't follow a redirect for an image.
const LOGO = 'https://www.qwohter.com/apple-touch-icon.png';

export const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

export const p = (html: string) => `<p style="margin:0 0 16px 0;font:400 16px/26px ${SANS};color:${CHARCOAL};">${html}</p>`;

/** Label/value rows in a cream box, e.g. Proposal and Project. Values are escaped here. */
export const details = (rows: [string, string][]) => `
  <p style="margin:0 0 16px 0;font:400 16px/26px ${SANS};color:${CHARCOAL};">${rows.filter(([, v]) => v).map(([k, v]) =>
    `<span style="color:${MUTED};">${k}:</span> ${escapeHtml(v)}`).join('<br>')}</p>`;

export interface Email {
  title: string;
  /** Inbox preview line, plain text. */
  preheader: string;
  /** Who it's from, shown at the top. A dealer's name on customer emails, so the customer sees their contractor, not us. */
  sender?: string;
  /** HTML, already escaped. */
  body: string;
  button?: { label: string; url: string };
  /** Small line under the button, HTML. */
  note?: string;
  /** Paragraph after the button, HTML. */
  aside?: string;
  /** Small centered line under the card, HTML. */
  footer: string;
}

export function emailHtml({ title, preheader, sender, body, button, note, aside, footer }: Email): string {
  const url = button ? escapeHtml(button.url) : '';
  const head = sender
    ? `<td valign="middle" style="font:600 16px/1.3 ${SANS};color:${CHARCOAL};">${escapeHtml(sender)}</td>`
    : `<td valign="middle"><img src="${LOGO}" width="40" height="40" alt="" style="display:block;border:0;border-radius:10px;"></td>
          <td valign="middle" style="padding-left:12px;font:400 24px/1 ${SERIF};color:${CHARCOAL};letter-spacing:-0.01em;">Qwohter</td>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(title)}</title>
<style>@media (max-width:480px){.card{padding:28px 24px !important}.title{font-size:26px !important;line-height:33px !important}}</style>
</head>
<body style="margin:0;padding:0;background:${CREAM};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};">
  <tr><td align="center" style="padding:48px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
      <tr><td class="card" style="background:#ffffff;border:1px solid ${LINE};border-radius:16px;padding:40px;">
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:32px;"><tr>
          ${head}
        </tr></table>
        <h1 class="title" style="margin:0 0 16px 0;font:400 30px/38px ${SERIF};color:${CHARCOAL};letter-spacing:-0.02em;">${escapeHtml(title)}</h1>
        ${body}${button ? `
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:16px;"><tr>
          <td style="border-radius:10px;background:${CORAL};">
            <a href="${url}" style="display:inline-block;padding:16px 32px;font:700 19px/1 ${SANS};color:#ffffff;text-decoration:none;border-radius:10px;">${escapeHtml(button.label)}</a>
          </td>
        </tr></table>` : ''}${note ? `
        <p style="margin:16px 0 0 0;font:400 13px/20px ${SANS};color:${MUTED};">${note}</p>` : ''}${aside ? `
        <p style="margin:32px 0 0 0;font:400 14px/22px ${SANS};color:${CHARCOAL};">${aside}</p>` : ''}${button ? `
        <p style="margin:32px 0 0 0;font:400 13px/20px ${SANS};color:${MUTED};">Button not working? Paste this into your browser:<br><a href="${url}" style="color:${CHARCOAL};word-break:break-all;">${url}</a></p>` : ''}
      </td></tr>
      <tr><td style="padding:24px 8px 0 8px;font:400 12px/19px ${SANS};color:${MUTED};text-align:center;">
        ${footer}
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}
