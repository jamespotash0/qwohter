// Wraps engine HTML in a print document: letter size, page breaks that don't cut tables, a locked-down CSP, and the
// customer's signature block after the text. The text itself is never moved or reworded, whoever's signature lines it holds.

const esc = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

// Nothing loads except inline styles and data: images/fonts. The renderer blocks the network too; this is the second lock.
const CSP = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

// One font and plain spacing, so every machine paginates alike.
const PRINT_CSS = `
@page { size: Letter; margin: 0.6in; @bottom-center { content: "Page " counter(page) " of " counter(pages); font: 8pt "Open Sans", sans-serif; color: #666; } }
html, body { margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body, body * { font-family: "Open Sans", sans-serif !important; letter-spacing: normal !important; word-spacing: normal !important; font-kerning: none !important; font-variant-ligatures: none !important; overflow-wrap: break-word; }
body { font-size: 10pt; line-height: 1.4; }
p, div, li, td, th, blockquote { text-align: left !important; text-justify: none !important; }
img { max-width: 100%; }
table { border-collapse: collapse; width: 100%; max-width: 100% !important; }
td, th { vertical-align: top; }
thead { display: table-header-group; }
tfoot { display: table-footer-group; }
tr, img, figure, li, blockquote { break-inside: avoid; }
h1, h2, h3, h4, h5, h6 { break-after: avoid; }
p { orphans: 3; widows: 3; }
`;

// What we add ourselves. For !important rules the earliest layer wins, and a layer without a name can't be reopened, so
// no CSS in the body can hide or restyle these. Signing needs the line as one run of 10pt Open Sans (see quote-pdf.ts).
// .sigkeep is an inline-block because Chrome never splits one; break-inside alone gives way when other rules compete.
// .sigline's margins leave room for the drawn signature and the record under it.
const OWN_CSS = `@layer {
html, body { display: block !important; position: static !important; float: none !important; height: auto !important; max-height: none !important; overflow: visible !important; opacity: 1 !important; transform: none !important; filter: none !important; clip-path: none !important; content-visibility: visible !important; }
.sigblock, .sigblock * { all: initial !important; direction: ltr !important; unicode-bidi: normal !important; display: block !important; font: 10pt/1.4 "Open Sans", sans-serif !important; font-kerning: none !important; font-variant-ligatures: none !important; color: #000 !important; }
.sigblock { clear: both !important; margin-top: 14pt !important; }
.sigkeep { display: inline-block !important; width: 100% !important; vertical-align: top !important; }
.accfor { font-weight: 700 !important; overflow-wrap: anywhere !important; }
.sigline { display: flex !important; white-space: nowrap !important; margin: 16pt 0 12pt !important; }
.brk, .rule { all: unset !important; }
.brk { overflow-wrap: anywhere !important; }
.rule { display: inline-block !important; max-width: 100% !important; height: 1em !important; border-bottom: 1px solid currentColor !important; }
:is(html, body, .sigblock, .sigblock *, .brk, .rule)::before, :is(html, body, .sigblock, .sigblock *, .brk, .rule)::after { content: none !important; }
:is(html, body, .sigblock, .sigblock *)::first-letter, :is(html, body, .sigblock, .sigblock *)::first-line { all: unset !important; }
}`;

// ---- the body's markup: enough of HTML's rules to tell text from tags and to close what was left open ----

const REST = `[^>=]*(?:=\\s*(?:"[^"]*"|'[^']*'|(?!["'\\s]))[^>=]*)*>`; // a tag after its name; only a value's quotes can hold ">"
const TOKEN = new RegExp([
  '<!--(?:-?>|[\\s\\S]*?(?:--!?>|$))|<(?:[!?]|/(?![a-z]))[^>]*(?:>|$)', // comments, and what browsers read as one
  `<(style|script|title|iframe|noembed|noframes)(?=[\\s/>])(${REST})([\\s\\S]*?)(?:</\\1(?=[\\s/>])${REST}|$)`,
  `<(/?)([a-z][^\\s/>]*)${REST}`,
  '[^<]+|<',
].join('|'), 'gi');
const NO_END = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'image', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
// These would change the page itself or turn our block into plain text. The tag goes, its text stays.
const DROP = new Set(['html', 'head', 'body', 'frameset', 'frame', 'plaintext', 'textarea', 'xmp', 'noscript']);

const UNDERSCORE = '(?:_|&#0*95(?:;|(?!\\d))|&#x0*5f(?:;|(?![\\da-f]))|&lowbar;|&UnderBar;)';
const rule = (count: number) => `<span class="rule" style="width:${count / 2}em !important"></span>`;
// A part number wider than the page would push a price off the sheet, so only such tokens may break anywhere.
const breakLong = (text: string) => text.replace(/[^\s<>]{24,}/g, (t) => `<span class="brk">${t}</span>`);

/** Blanks become drawn rules: they look the same but can't be taken for the place to sign. */
function drawBlanks(text: string): string {
  let out = '', pos = 0;
  for (const m of text.matchAll(new RegExp(`${UNDERSCORE}+`, 'gi'))) {
    const end = m.index + m[0].length;
    const count = m[0].match(new RegExp(UNDERSCORE, 'gi'))!.length;
    // A short run next to a tag may be part of a longer blank; inside a word it is just an underscore.
    if (count < 4 && m.index > 0 && end < text.length) continue;
    out += breakLong(text.slice(pos, m.index)) + rule(count);
    pos = end;
  }
  return out + breakLong(text.slice(pos));
}

/** The body with blanks drawn and nothing left open, so what follows it is not inside any of it. */
function closedBody(body: string): string {
  const open: string[] = [];
  let out = '';
  for (const [token, raw, attrs, css, slash, tag] of body.matchAll(TOKEN)) {
    if (raw) {
      // Text can come from CSS too: content: "Signature ____".
      if (raw.toLowerCase() === 'style') out += `<style${attrs}${css.replace(/(?:_|\\0{0,4}5f\s?){4,}/gi, '___ ___')}</style>`;
    } else if (tag) {
      const name = tag.toLowerCase();
      if (DROP.has(name)) continue;
      out += token;
      if (!slash) { if (!NO_END.has(name)) open.push(name); }
      // Out of order, browsers may ignore an end tag. Counting it as still open is safe: spare end tags do nothing.
      else if (open[open.length - 1] === name) open.pop();
    } else if (token === '<') out += '&lt;'; // includes a tag that never ends, which would swallow what follows
    else if (!token.startsWith('<')) out += drawBlanks(token);
  }
  // A spare </p> would add an empty paragraph; the start of a <div> ends an open one just as well.
  return out + open.reverse().map((name) => (name === 'p' ? '<div hidden></div>' : `</${name}>`)).join('');
}

function signatureBlock(acceptedFor: string): string {
  const who = acceptedFor.trim();
  return `<div class="sigblock"><div class="sigkeep">${who ? `<div class="accfor">Accepted for ${drawBlanks(esc(who))}</div>` : ''}`
    + `<div class="sigline">Signature: ${'_'.repeat(30)} Date: ${'_'.repeat(12)}</div><div class="printed">Printed name: ${rule(36)}</div></div></div>`;
}

/** A complete HTML document ready for Chrome to print. */
export function printDocument(body: string, title: string, opts: { acceptedFor?: string } = {}): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><title>${esc(title)}</title><style>${OWN_CSS}${PRINT_CSS}</style></head><body>${closedBody(body)}${signatureBlock(opts.acceptedFor ?? '')}</body></html>`;
}
