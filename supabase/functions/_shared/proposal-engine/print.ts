// Wraps engine HTML in a print document: letter size, page breaks that don't cut tables, a locked-down CSP,
// and the customer's signature line rewritten so the finished PDF's text scan always finds it.

const esc = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

// Nothing loads except inline styles and data: images/fonts. The renderer blocks the network too; this is the second lock.
const CSP = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

// !important on text rules: the scan finds the signature only when one PDF text run holds "Signature" and "____",
// and justified text, letter-spacing or a fallback font would split the run. One font so every machine paginates alike.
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
tr, img, figure, li, blockquote, .keep { break-inside: avoid; }
h1, h2, h3, h4, h5, h6 { break-after: avoid; }
p { orphans: 3; widows: 3; }
.brk { overflow-wrap: anywhere !important; }
.rule { display: inline-block; height: 1em; border-bottom: 1px solid currentColor; vertical-align: baseline; }
.sigline { all: initial !important; display: block !important; box-sizing: border-box !important; margin: 8pt 0 !important; padding: 0 !important; font: 10pt/1.4 "Open Sans", sans-serif !important; color: #000 !important; white-space: nowrap !important; text-transform: none !important; letter-spacing: normal !important; word-spacing: normal !important; text-align: left !important; flex: 0 0 100% !important; grid-column: 1 / -1 !important; break-inside: avoid !important; break-before: avoid !important; }
.sigline::first-letter, .sigline::first-line { all: unset !important; }
`;

// ---- minimal HTML scan: enough to find text runs, the elements around them, and where they close ----

interface El { name: string; openStart: number; closeEnd: number }
interface Tok { start: number; end: number; stack: El[] }

const TOKEN = /<!--[\s\S]*?-->|<(style|script)\b(?:"[^"]*"|'[^']*'|[^>"'])*>[\s\S]*?<\/\1\s*>|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+|</gi;
const VOID = new Set(['br', 'hr', 'img', 'col', 'input', 'meta', 'link', 'wbr']);
const INLINE = new Set(['span', 'b', 'strong', 'i', 'em', 'u', 'small', 'sup', 'sub', 'a', 'font', 's', 'mark', 'abbr', 'code']);
const IMPLIES: Record<string, string[]> = {
  li: ['li'], td: ['td', 'th'], th: ['td', 'th'], tr: ['tr', 'td', 'th'], thead: ['thead', 'tbody', 'tfoot', 'tr', 'td', 'th'],
  tbody: ['thead', 'tbody', 'tfoot', 'tr', 'td', 'th'], tfoot: ['thead', 'tbody', 'tfoot', 'tr', 'td', 'th'],
};
const CLOSES_P = new Set(['div', 'table', 'ul', 'ol', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'blockquote', 'hr', 'header', 'footer', 'article', 'figure']);

/** Text runs with the elements open around each. */
function scan(html: string): Tok[] {
  const toks: Tok[] = [];
  const stack: El[] = [];
  for (const m of html.matchAll(TOKEN)) {
    const start = m.index as number, end = start + m[0].length;
    const name = m[3]?.toLowerCase();
    if (!name) { if (!m[1] && !m[0].startsWith('<')) toks.push({ start, end, stack: [...stack] }); continue; }
    if (m[2]) { // closing tag: close the nearest match, implicitly closing what sits above it
      const at = stack.map((e) => e.name).lastIndexOf(name);
      if (at < 0) continue;
      while (stack.length - 1 > at) (stack.pop() as El).closeEnd = start;
      (stack.pop() as El).closeEnd = end;
      continue;
    }
    for (;;) { // opening tag: some elements end the previous one
      const top = stack[stack.length - 1];
      if (top && (IMPLIES[name]?.includes(top.name) || (top.name === 'p' && CLOSES_P.has(name)))) top.closeEnd = start, stack.pop(); else break;
    }
    if (VOID.has(name) || m[4].trimEnd().endsWith('/')) continue;
    stack.push({ name, openStart: start, closeEnd: html.length });
  }
  return toks;
}

// ---- the signature line ----

const BLANK = '(?:_|&#0*95;|&#x0*5f;|&lowbar;|&UnderBar;){4,}';
const SIG = new RegExp(`(signature)((?:(?!${BLANK})[\\s\\S])*?)(${BLANK})`, 'gi');
const DATE = new RegExp(`^((?:&nbsp;|\\s|[,;|/-])*)(date)((?:(?!${BLANK})[\\s\\S])*?)(${BLANK})`, 'i');
const SELLER = /\b(dealer|contractor|seller|company|submitted by)\b/i;
const SHORT = 40;
const LAYOUT = /display\s*:\s*(?:inline-)?(?:flex|grid)|\bcolumns?\s*:|column-count|float\s*:|position\s*:\s*(?:absolute|fixed)/i;

export interface PrintOptions { sellerNames?: string[] }

interface Cand {
  tok: Tok; from: number; to: number; between: string; sigBlank: [number, number]; seller: boolean;
  date?: { between: string; blank: [number, number] };
}

const plain = (s: string) => s.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');

function candidates(html: string, toks: Tok[], opts: PrintOptions): Cand[] {
  const names = (opts.sellerNames ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean);
  const out: Cand[] = [];
  toks.forEach((tok, i) => {
    const text = html.slice(tok.start, tok.end);
    for (const m of text.matchAll(SIG)) {
      const at = m.index as number;
      const pre = plain(text.slice(0, at));
      // The label may sit in the previous element ("Dealer" / "Signature: ___"), so a short previous run counts too.
      const prevTok = toks[i - 1];
      const prev = prevTok && pre.trim().length < SHORT ? plain(html.slice(prevTok.start, prevTok.end)).trim() : '';
      const label = `${prev.length <= SHORT ? prev : ''} ${pre.slice(-SHORT)} ${plain(m[2])}`.toLowerCase();
      const blankFrom = tok.start + at + m[1].length + m[2].length;
      const c: Cand = {
        tok, from: tok.start + at, to: blankFrom + m[3].length, between: m[2], sigBlank: [blankFrom, blankFrom + m[3].length],
        seller: SELLER.test(label) || names.some((n) => label.includes(n)),
      };
      const d = text.slice(c.to - tok.start).match(DATE);
      if (d) {
        const dFrom = c.to + d[1].length + d[2].length + d[3].length;
        c.date = { between: d[3], blank: [dFrom, dFrom + d[4].length] };
        c.to = dFrom + d[4].length;
      }
      out.push(c);
    }
  });
  return out;
}

/** True exactly when printDocument finds a customer signature line to normalize. */
export function hasSignatureMarker(html: string, opts: PrintOptions = {}): boolean {
  return candidates(html, scan(html), opts).some((c) => !c.seller);
}

interface Edit { start: number; end: number; text: string }

// Words kept next to the blank must be short; a long sentence would not fit on one unwrapped line.
const short = (between: string) => (between.length <= SHORT ? between : null);

function normalizeSignature(html: string, opts: PrintOptions): string {
  const all = candidates(html, scan(html), opts);
  const mine = all.filter((c) => !c.seller).pop();
  if (!mine) return html;

  const edits: Edit[] = [];
  // The dealer's own lines look the same but are drawn, so the scan can't mistake them for the customer's.
  for (const c of all.filter((x) => x.seller)) {
    for (const [s, e] of [c.sigBlank, ...(c.date ? [c.date.blank] : [])]) {
      edits.push({ start: s, end: e, text: `<span class="rule" style="width:${((e - s) * 0.4).toFixed(1)}em"></span>` });
    }
  }

  const sigBetween = short(mine.between);
  const dateBetween = mine.date ? short(mine.date.between) : ': ';
  // A long label stays where it was; only the blank moves into the normalized line.
  const left = sigBetween === null ? mine.sigBlank[0] : mine.from;
  const line = `<div class="sigline">Signature${sigBetween ?? ': '}${'_'.repeat(30)} Date${dateBetween ?? ': '}${'_'.repeat(12)}</div>`;
  const stack = mine.tok.stack;
  if (!stack.length) {
    edits.push({ start: left, end: mine.to, text: `<div class="keep">${line}</div>` });
  } else {
    edits.push({ start: left, end: mine.to, text: '' });
    // Out of tables and lists (narrow cells, split rows); otherwise right after the block it sat in.
    const block = [...stack].reverse().find((e) => !INLINE.has(e.name)) ?? stack[0];
    const container = stack.find((e) => ['table', 'ul', 'ol', 'dl'].includes(e.name));
    const top = stack[0];
    // Flex, grid, columns and floats would put the line beside things; there it goes after the whole block.
    const landing = LAYOUT.test(html) ? top : container && stack.indexOf(container) < stack.indexOf(block) ? container : block;
    edits.push({ start: top.openStart, end: top.openStart, text: '<div class="keep">' });
    edits.push({ start: landing.closeEnd, end: landing.closeEnd, text: line });
    edits.push({ start: top.closeEnd, end: top.closeEnd, text: '</div>' });
  }
  // At one position the opener goes first and the line before the closer: the order they were pushed.
  const ordered = edits.map((e, i) => ({ ...e, i })).sort((a, b) => a.start - b.start || a.i - b.i);
  let out = '', pos = 0;
  for (const e of ordered) { out += html.slice(pos, e.start) + e.text; pos = Math.max(pos, e.end); }
  return out + html.slice(pos);
}

// A part number wider than the page would push a price off the sheet, so only such tokens may break anywhere;
// short ones (prices) stay whole.
function breakLongTokens(html: string): string {
  let inSigline = false;
  let out = '', pos = 0;
  for (const m of html.matchAll(TOKEN)) {
    if (m[3]) inSigline = !m[2] && /class="sigline"/.test(m[0]);
    else if (!inSigline && !m[1] && !m[0].startsWith('<')) {
      const wrapped = m[0].replace(/[^\s<>]{24,}/g, (t) => (/^(?:_|&#0*95;)+$/i.test(t) ? t : `<span class="brk">${t}</span>`));
      out += html.slice(pos, m.index) + wrapped;
      pos = (m.index as number) + m[0].length;
    }
  }
  return out + html.slice(pos);
}

/** A complete HTML document ready for Chrome to print. */
export function printDocument(body: string, title: string, opts: PrintOptions = {}): string {
  const content = breakLongTokens(normalizeSignature(body, opts));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body>${content}</body></html>`;
}
