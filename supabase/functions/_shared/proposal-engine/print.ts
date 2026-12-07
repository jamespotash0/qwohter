// Wraps engine HTML in a print document: letter size, page breaks that don't cut tables, a locked-down CSP,
// and a signature line the finished PDF's text scan always finds, exactly once, and always the customer's.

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
tr, img, figure, li, blockquote { break-inside: avoid; }
h1, h2, h3, h4, h5, h6 { break-after: avoid; }
p { orphans: 3; widows: 3; }
.brk { overflow-wrap: anywhere !important; }
.rule { display: inline-block; max-width: 100%; height: 1em; border-bottom: 1px solid currentColor; vertical-align: baseline; }
.sigline, .accfor, .printed { all: initial !important; display: block !important; box-sizing: border-box !important; margin: 0 !important; padding: 0 !important; font: 10pt/1.4 "Open Sans", sans-serif !important; color: #000 !important; text-transform: none !important; letter-spacing: normal !important; word-spacing: normal !important; text-align: left !important; flex: 0 0 100% !important; grid-column: 1 / -1 !important; }
.sigline { white-space: nowrap !important; margin: 8pt 0 !important; break-inside: avoid !important; break-before: avoid !important; }
.accfor { font-weight: 700 !important; overflow-wrap: anywhere !important; break-after: avoid !important; }
.printed { margin-top: 4pt !important; }
.sigblock { display: block; margin-top: 14pt; break-inside: avoid; break-before: avoid; }
.sigline::first-letter, .sigline::first-line { all: unset !important; }
`;

// ---- minimal HTML scan: enough to find text runs, the elements around them, and where they close ----

interface El { name: string; raw: string; openStart: number; closeEnd: number }
interface Tok { start: number; end: number; stack: El[] }

const TOKEN = /<!--[\s\S]*?-->|<(style|script|title)\b(?:"[^"]*"|'[^']*'|[^>"'])*>[\s\S]*?<\/\1\s*>|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+|</gi;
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
    stack.push({ name, raw: m[0], openStart: start, closeEnd: html.length });
  }
  return toks;
}

// ---- what is hidden ----

const HIDE = /display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|opacity\s*:\s*0(?![.\d])|font-size\s*:\s*0(?![.\d%a-z])|color\s*:\s*transparent/i;

// Simple selectors (.class, #id, tag) in <style> rules that hide what they match.
function hiders(html: string): Set<string> {
  const out = new Set<string>();
  for (const s of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    for (const r of s[1].matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!HIDE.test(r[2])) continue;
      for (const sel of r[1].split(',')) { const t = sel.trim().toLowerCase(); if (/^[.#]?[\w-]+$/.test(t)) out.add(t); }
    }
  }
  return out;
}

function isHidden(stack: El[], rules: Set<string>): boolean {
  return stack.some((e) => {
    const attrs = e.raw.slice(1 + e.name.length);
    const style = /style\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    if (style && HIDE.test(style[1] ?? style[2])) return true;
    if (/\shidden(?=[\s=>/]|$)/i.test(attrs)) return true;
    if (rules.has(e.name)) return true;
    const cls = /class\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    if ((cls?.[1] ?? cls?.[2] ?? '').split(/\s+/).some((c) => c && rules.has(`.${c.toLowerCase()}`))) return true;
    const id = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    return !!id && rules.has(`#${(id[1] ?? id[2]).toLowerCase()}`);
  });
}

// ---- the signature line ----

const UNIT = '(?:_|&#0*95;|&#x0*5f;|&lowbar;|&UnderBar;)';
const BLANK = `${UNIT}{4,}`;
const SIG = new RegExp(`(signature)((?:(?!${BLANK})[\\s\\S])*?)(${BLANK})`, 'gi');
const DATE = new RegExp(`^((?:&nbsp;|\\s|[,;|/-])*)(date)((?:(?!${BLANK})[\\s\\S])*?)(${BLANK})`, 'i');
// Any party at all counts as a label: guessing whose line it is is how the wrong person ends up signing.
const PARTY = /\b(dealer|contractor|subcontractor|seller|vendor|supplier|company|customer|client|owner|architect|buyer|purchaser|builder|installer|manufacturer|submitted by|accepted by|approved by|prepared by|on behalf|representative)\b/i;
const SHORT = 40;

export interface PrintOptions { sellerNames?: string[]; acceptedFor?: string }

interface Cand {
  tok: Tok; from: number; to: number; between: string; sigBlank: [number, number]; visible: boolean;
  date?: { between: string; blank: [number, number] };
}

const plain = (s: string) => s.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');

function candidates(html: string, toks: Tok[]): Cand[] {
  const rules = hiders(html);
  const out: Cand[] = [];
  for (const tok of toks) {
    const text = html.slice(tok.start, tok.end);
    for (const m of text.matchAll(SIG)) {
      const blankFrom = tok.start + (m.index as number) + m[1].length + m[2].length;
      const c: Cand = {
        tok, from: tok.start + (m.index as number), to: blankFrom + m[3].length, between: m[2],
        sigBlank: [blankFrom, blankFrom + m[3].length], visible: !isHidden(tok.stack, rules),
      };
      const d = text.slice(c.to - tok.start).match(DATE);
      if (d) {
        const dFrom = c.to + d[1].length + d[2].length + d[3].length;
        c.date = { between: d[3], blank: [dFrom, dFrom + d[4].length] };
        c.to = dFrom + d[4].length;
      }
      out.push(c);
    }
  }
  return out;
}

/** True when a visible text run holds "Signature" and a blank, which is what the PDF scan looks for. */
export function hasSignatureMarker(html: string): boolean {
  return candidates(html, scan(html)).some((c) => c.visible);
}

/** Judged strictly: anything that might say whose line this is means we add our own block instead. */
function labelled(html: string, toks: Tok[], c: Cand, opts: PrintOptions): boolean {
  const text = html.slice(c.tok.start, c.tok.end);
  const at = c.from - c.tok.start;
  if (plain(text.slice(0, at)).replace(/\s+/g, '') !== '') return true; // text before it on the line
  const names = [...(opts.sellerNames ?? []), opts.acceptedFor ?? ''].map((n) => n.trim().toLowerCase()).filter((n) => n.length >= 3);
  const names_ = (s: string) => names.some((n) => s.toLowerCase().includes(n));
  const party = (s: string) => PARTY.test(s) || names_(s);
  if (party(plain(c.between)) || party(plain(text.slice(c.to - c.tok.start)))) return true;

  const runs = toks.filter((t) => plain(html.slice(t.start, t.end)).trim() !== '');
  const i = runs.indexOf(c.tok);
  const around = [...runs.slice(Math.max(0, i - 3), i), ...runs.slice(i + 1, i + 3)];
  // A column header or a neighbouring cell counts however far away it is.
  const table = c.tok.stack.find((e) => e.name === 'table');
  if (table) around.push(...runs.filter((t) => t !== c.tok && t.start >= table.openStart && t.end <= table.closeEnd));
  return around.some((t) => party(plain(html.slice(t.start, t.end))));
}

interface Edit { start: number; end: number; text: string }

// Words kept next to the blank must be short; a long sentence would not fit on one unwrapped line.
const short = (between: string) => (between.length <= SHORT ? between : null);
const LAYOUT = /display\s*:\s*(?:inline-)?(?:flex|grid)|\bcolumns?\s*:|column-count|float\s*:|position\s*:\s*(?:absolute|fixed)/i;
const rule = (em: number) => `<span class="rule" style="width:${em.toFixed(1)}em"></span>`;
const line = (sigBetween: string, dateBetween: string) => `<div class="sigline">Signature${sigBetween}${'_'.repeat(30)} Date${dateBetween}${'_'.repeat(12)}</div>`;

function normalizeSignature(html: string, opts: PrintOptions): string {
  const toks = scan(html);
  const visible = candidates(html, toks).filter((c) => c.visible);
  const mine = visible.length === 1 && !labelled(html, toks, visible[0], opts) ? visible[0] : null;

  const edits: Edit[] = [];
  // Every other blank is drawn, so it looks the same but can never be picked up as the place to sign.
  for (const tok of toks) {
    const text = html.slice(tok.start, tok.end);
    for (const m of text.matchAll(new RegExp(BLANK, 'gi'))) {
      const start = tok.start + (m.index as number);
      edits.push({ start, end: start + m[0].length, text: rule((m[0].match(new RegExp(UNIT, 'gi')) as string[]).length * 0.5) });
    }
  }

  let tail = '';
  if (mine) {
    const sigBetween = short(mine.between);
    const dateBetween = mine.date ? short(mine.date.between) : ': ';
    // A long label stays where it was; only the blank moves into the normalized line.
    const left = sigBetween === null ? mine.sigBlank[0] : mine.from;
    const gone = edits.filter((e) => e.start >= left && e.end <= mine.to);
    gone.forEach((e) => edits.splice(edits.indexOf(e), 1));
    const l = line(sigBetween ?? ': ', dateBetween ?? ': ');
    const stack = mine.tok.stack;
    if (!stack.length) {
      edits.push({ start: left, end: mine.to, text: l });
    } else {
      // Out of tables and lists (narrow cells, split rows); otherwise right after the block it sat in.
      const block = [...stack].reverse().find((e) => !INLINE.has(e.name)) ?? stack[0];
      const container = stack.find((e) => ['table', 'ul', 'ol', 'dl'].includes(e.name));
      // Flex, grid, columns and floats would put the line beside things; there it goes after the whole block.
      const landing = LAYOUT.test(html) ? stack[0] : container && stack.indexOf(container) < stack.indexOf(block) ? container : block;
      const text = html.slice(mine.tok.start, mine.tok.end);
      const innerFrom = landing.openStart + landing.raw.length;
      const alone = landing === block && !LAYOUT.test(html)
        && html.slice(innerFrom, mine.from).trim() === '' && text.slice(0, mine.from - mine.tok.start).trim() === ''
        && text.slice(mine.to - mine.tok.start).trim() === ''
        && new RegExp(`^\\s*(?:</${landing.name}\\s*>)?$`, 'i').test(html.slice(mine.tok.end, landing.closeEnd));
      // When the line was all its element held, the empty shell would only give a page break somewhere to hide.
      if (alone) edits.push({ start: landing.openStart, end: landing.closeEnd, text: l });
      else {
        edits.push({ start: left, end: mine.to, text: '' });
        edits.push({ start: landing.closeEnd, end: landing.closeEnd, text: l });
      }
    }
  } else {
    const who = (opts.acceptedFor ?? '').trim();
    tail = `<div class="sigblock">${who ? `<div class="accfor">Accepted for ${esc(who)}</div>` : ''}${line(': ', ': ')}<div class="printed">Printed name: ${rule(18)}</div></div>`;
  }
  const ordered = edits.map((e, i) => ({ ...e, i })).sort((a, b) => a.start - b.start || a.i - b.i);
  let out = '', pos = 0;
  for (const e of ordered) { out += html.slice(pos, e.start) + e.text; pos = Math.max(pos, e.end); }
  return out + html.slice(pos) + tail;
}

// A part number wider than the page would push a price off the sheet, so only such tokens may break anywhere;
// short ones (prices) stay whole.
function breakLongTokens(html: string): string {
  let inOurs = false;
  let out = '', pos = 0;
  for (const m of html.matchAll(TOKEN)) {
    if (m[3]) inOurs = !m[2] && /class="(?:sigline|accfor|printed)"/.test(m[0]);
    else if (!inOurs && !m[1] && !m[0].startsWith('<')) {
      const wrapped = m[0].replace(/[^\s<>]{24,}/g, (t) => `<span class="brk">${t}</span>`);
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
