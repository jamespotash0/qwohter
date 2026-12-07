// Wraps engine HTML in a print document: letter size, page breaks that don't cut tables or the signature, a locked-down CSP.

const esc = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

// Nothing loads except inline styles and data: images/fonts. The renderer blocks the network too; this is the second lock.
const CSP = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

// !important on text rules: the scan finds the signature only when one PDF text run holds "Signature" and "____",
// and justified text, letter-spacing or a fallback font would split the run. One font so every machine paginates alike.
const PRINT_CSS = `
@page { size: Letter; margin: 0.6in; @bottom-center { content: "Page " counter(page) " of " counter(pages); font: 8pt "Open Sans", sans-serif; color: #666; } }
html, body { margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body, body * { font-family: "Open Sans", sans-serif !important; letter-spacing: normal !important; word-spacing: normal !important; font-kerning: none !important; font-variant-ligatures: none !important; }
body { font-size: 10pt; line-height: 1.4; }
p, div, li, td, th, blockquote { text-align: left !important; text-justify: none !important; }
img { max-width: 100%; }
table { border-collapse: collapse; width: 100%; }
thead { display: table-header-group; }
tfoot { display: table-footer-group; }
tr, img, figure, li, blockquote { break-inside: avoid; }
h1, h2, h3, h4, h5, h6 { break-after: avoid; }
p { orphans: 3; widows: 3; }
[data-block="acceptance"], [data-block="signature"] { break-inside: avoid; }
`;

/** A complete HTML document ready for Chrome to print. */
export function printDocument(body: string, title: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body>${body}</body></html>`;
}

/** True when one text run holds "Signature" then four or more underscores: what send-for-signature's PDF scan looks for. */
export function hasSignatureMarker(html: string): boolean {
  return html
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .split(/<[^>]*>/)
    .some((run) => /Signature[\s\S]*_{4,}/.test(run));
}
