// Wraps engine HTML in a print document: letter size, page breaks that don't cut tables, a locked-down CSP, and the
// customer's signature block after the text. The text itself is never moved or reworded, whoever's signature lines it holds.

const esc = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

// Nothing loads except inline styles and data: images/fonts. The renderer blocks the network too; this is the second lock.
const CSP = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

// Embedded fonts only (quote-css.ts allows those names) and plain spacing, so every machine paginates alike.
// Open Sans unless the template names another, the way the dealer's sample does.
const PRINT_CSS = `
@page { size: Letter; margin: 0.6in; @bottom-center { content: "Page " counter(page) " of " counter(pages); font: 8pt "Open Sans", sans-serif; color: #666; } }
html, body { margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body, body * { letter-spacing: normal !important; word-spacing: normal !important; font-kerning: none !important; font-variant-ligatures: none !important; overflow-wrap: break-word; }
body { font-family: "Open Sans", sans-serif; font-size: 10pt; line-height: 1.4; }
img { max-width: 100%; }
table { border-collapse: collapse; width: 100%; max-width: 100% !important; }
td, th { vertical-align: top; }
thead { display: table-header-group; }
tfoot { display: table-footer-group; }
tr, img, figure, li, blockquote { break-inside: avoid; }
h1, h2, h3, h4, h5, h6 { break-after: avoid; }
p { orphans: 3; widows: 3; }
`;

/** Fonts the renderer embeds (api/_word-fonts.ts beside Open Sans), so print never falls back to a machine's own. */
export const FONTS = ['Open Sans', 'Times New Roman', 'Arial', 'Calibri', 'Cambria'];
const FONT_FOR: Record<string, string> = { serif: 'Times New Roman', 'sans-serif': 'Open Sans' };

/** Each font-family keeps only embedded fonts, then Open Sans. A saved template naming another font still prints. */
export function embeddedFonts(css: string): string {
  return css.replace(/(font-family\s*:\s*)([^;}]*)/gi, (_, prop: string, list: string) => {
    const names = list.split(',').map((n) => n.trim().replace(/^["']|["']$/g, ''))
      .map((n) => FONTS.find((f) => f.toLowerCase() === n.toLowerCase()) ?? FONT_FOR[n.toLowerCase()]).filter((n): n is string => !!n);
    return `${prop}${[...new Set([...names, 'Open Sans'])].map((n) => `'${n}'`).join(', ')}, sans-serif`;
  });
}

// What we add ourselves. It is marked with data-qw, which the template parser refuses and closedBody takes off the body, so
// these rules never reach the dealer's own elements. For !important rules the earliest layer wins, and a layer without a
// name can't be reopened, so no CSS in the body can hide or restyle ours. Signing needs the line as one run of 10pt Open Sans (see quote-pdf.ts).
// "keep" is an inline-block because Chrome never splits one; break-inside alone gives way when other rules compete.
// The margins of "line" leave room for the drawn signature and the record under it.
const OWN_CSS = `@layer {
html, body { display: block !important; position: static !important; float: none !important; height: auto !important; max-height: none !important; overflow: visible !important; opacity: 1 !important; transform: none !important; filter: none !important; clip-path: none !important; content-visibility: visible !important; }
[data-qw="block"], [data-qw="block"] * { all: initial !important; direction: ltr !important; unicode-bidi: normal !important; display: block !important; font: 10pt/1.4 "Open Sans", sans-serif !important; font-kerning: none !important; font-variant-ligatures: none !important; color: #000 !important; }
[data-qw="block"] { clear: both !important; margin-top: 14pt !important; }
[data-qw="keep"] { display: inline-block !important; width: 100% !important; vertical-align: top !important; }
[data-qw="for"] { font-weight: 700 !important; overflow-wrap: anywhere !important; }
[data-qw="line"] { display: flex !important; white-space: nowrap !important; margin: 16pt 0 12pt !important; }
[data-qw="brk"], [data-qw="rule"] { all: unset !important; }
[data-qw="brk"] { overflow-wrap: anywhere !important; }
[data-qw="gap"] { all: unset !important; display: inline-block !important; width: 0.25em !important; }
[data-qw="rule"] { display: inline-block !important; max-width: 100% !important; height: 1em !important; border-bottom: 1px solid currentColor !important; }
:is(html, body, [data-qw="block"], [data-qw="block"] *, [data-qw="brk"], [data-qw="gap"], [data-qw="rule"])::before, :is(html, body, [data-qw="block"], [data-qw="block"] *, [data-qw="brk"], [data-qw="gap"], [data-qw="rule"])::after { content: none !important; }
:is(html, body, [data-qw="block"], [data-qw="block"] *)::first-letter, :is(html, body, [data-qw="block"], [data-qw="block"] *)::first-line { all: unset !important; }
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
const rule = (count: number) => `<span data-qw="rule" style="width:${count / 2}em !important"></span>`;
/** Finds drawn blanks in a printed document. */
export const BLANK = '[data-qw="rule"]';
const GAP = '<span data-qw="gap"></span>';
// A part number wider than the page would push a price off the sheet, so only such tokens may break anywhere.
const breakLong = (text: string) => text.replace(/[^\s<>]{24,}/g, (t) => `<span data-qw="brk">${t}</span>`);

interface Run { start: number; end: number; count: number; first: boolean; last: boolean }
/** Every run of underscores in a text, and whether it is the first or last thing in it. */
function runsIn(text: string): Run[] {
  const from = text.length - text.trimStart().length, to = text.trimEnd().length;
  return [...text.matchAll(new RegExp(`${UNDERSCORE}+`, 'gi'))].map((m) => {
    const end = m.index + m[0].length;
    return { start: m.index, end, count: m[0].match(new RegExp(UNDERSCORE, 'gi'))!.length, first: m.index === from, last: end === to };
  });
}

/**
 * Blanks become drawn rules: they look the same but can't be taken for the place to sign. A blank can be split between
 * elements, so `before` and `after` are the underscores that meet this text's ends.
 */
function drawBlanks(text: string, before = 0, after = 0): string {
  let out = '', pos = 0;
  for (const { start, end, count, first, last } of runsIn(text)) {
    if (count + (first ? before : 0) + (last ? after : 0) < 4) continue;
    // "KW_" beside a blank keeps its underscore; the gap keeps the two from reading as one blank.
    const inWord = count < 4 && (/[^\s:]$/.test(text.slice(Math.max(0, start - 6), start).replace(/&nbsp;$/i, ' ')) || /^[^\s:]/.test(text.slice(end, end + 6).replace(/^&nbsp;/i, ' ')));
    out += breakLong(text.slice(pos, start)) + (inWord ? `${first ? GAP : ''}${text.slice(start, end)}${last ? GAP : ''}` : rule(count));
    pos = end;
  }
  return out + breakLong(text.slice(pos));
}

interface Piece { html?: string; text?: string }

/** For each text, the underscores that end the text before it, or with `back` start the one after, whatever tags lie between. */
function touching(pieces: Piece[], back: boolean): Map<Piece, number> {
  const out = new Map<Piece, number>();
  let run = 0;
  for (const p of back ? [...pieces].reverse() : pieces) {
    if (!p.text?.trim()) continue;
    out.set(p, run);
    const edge = runsIn(p.text).find((r) => (back ? r.first : r.last));
    run = !edge ? 0 : edge.first && edge.last ? run + edge.count : edge.count;
  }
  return out;
}

const notOurs = (tag: string) => tag.replace(/data-qw/gi, 'data-other');

/** The body with blanks drawn and nothing left open, so what follows it is not inside any of it. */
function closedBody(body: string): string {
  const open: string[] = [];
  const out: Piece[] = [];
  for (const [token, raw, attrs, css, slash, tag] of body.matchAll(TOKEN)) {
    if (raw) {
      // Text can come from CSS too: content: "Signature ____".
      if (raw.toLowerCase() === 'style') out.push({ html: `<style${notOurs(attrs!)}${embeddedFonts(css!).replace(/(?:_|\\0{0,4}5f\s?){4,}/gi, '___ ___')}</style>` });
    } else if (tag) {
      const name = notOurs(tag.toLowerCase()); // as written out, or its end tag wouldn't match
      if (DROP.has(name)) continue;
      out.push({ html: notOurs(token).replace(/(\sstyle\s*=\s*)("[^"]*"|'[^']*')/i, (_, at: string, v: string) => at + v[0] + embeddedFonts(v.slice(1, -1)).replace(/'/g, v[0] === "'" ? '"' : "'") + v[0]) });
      if (!slash) { if (!NO_END.has(name)) open.push(name); }
      // Out of order, browsers may ignore an end tag. Counting it as still open is safe: spare end tags do nothing.
      else if (open[open.length - 1] === name) open.pop();
    } else if (token === '<') out.push({ text: '&lt;' }); // includes a tag that never ends, which would swallow what follows
    else if (!token.startsWith('<')) out.push({ text: token });
  }
  const before = touching(out, false), after = touching(out, true);
  const drawn = out.map((p) => p.html ?? drawBlanks(p.text!, before.get(p), after.get(p))).join('');
  // A spare </p> would add an empty paragraph; the start of a <div> ends an open one just as well.
  return drawn + open.reverse().map((name) => (name === 'p' ? '<div hidden></div>' : `</${name}>`)).join('');
}

function signatureBlock(acceptedFor: string): string {
  const who = acceptedFor.trim();
  return `<div data-qw="block"><div data-qw="keep">${who ? `<div data-qw="for">Accepted for ${drawBlanks(esc(who))}</div>` : ''}`
    + `<div data-qw="line">Signature: ${'_'.repeat(30)} Date: ${'_'.repeat(12)}</div><div data-qw="name">Printed name: ${rule(36)}</div></div></div>`;
}

/** A complete HTML document ready for Chrome to print. */
export function printDocument(body: string, title: string, opts: { acceptedFor?: string } = {}): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><title>${esc(title)}</title><style>${OWN_CSS}${PRINT_CSS}</style></head><body>${closedBody(body)}${signatureBlock(opts.acceptedFor ?? '')}</body></html>`;
}
