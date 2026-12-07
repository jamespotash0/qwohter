// The quote template language: a strict parser, and code that writes every item and price row.
// data-each="items" | "pricing" repeats its element; data-if="<path>" leaves its element out when the value is '';
// data-band="#rrggbb" makes a top-level element a dark banner, in colours only code can write.
// Anything a browser might read differently from this parser is refused, never guessed at.
import { BLOCK_REF, SLOT, fillSlot, render } from './slots.ts';
import type { Locked, ProposalView } from './types.ts';

export interface El { tag: string; attrs: [string, string][]; children: TplNode[] }
export type TplNode = string | El;
export class TemplateError extends Error {}

export const isEl = (n: TplNode): n is El => typeof n !== 'string';
export const attr = (el: El, name: string): string | undefined => el.attrs.find(([a]) => a === name)?.[1];

export const INLINE = new Set(['span', 'b', 'strong', 'i', 'em', 'u', 'small', 'sup', 'sub', 'br', 'img']);
const FLOW = new Set(['div', 'section', 'header', 'footer', 'main', 'article', 'blockquote', 'figure', 'figcaption', 'li', 'td', 'th']);
const VOID = new Set(['br', 'hr', 'img', 'col']);
// Elements a browser only keeps in place inside these parents, and parents that hold nothing else.
const PARENTS: Record<string, string[]> = {
  thead: ['table'], tbody: ['table'], tfoot: ['table'], colgroup: ['table'], col: ['colgroup'],
  tr: ['table', 'thead', 'tbody', 'tfoot'], td: ['tr'], th: ['tr'], li: ['ul', 'ol'],
};
const ONLY: Record<string, string[]> = {
  table: ['thead', 'tbody', 'tfoot', 'colgroup', 'tr'], thead: ['tr'], tbody: ['tr'], tfoot: ['tr'], colgroup: ['col'], tr: ['td', 'th'], ul: ['li'], ol: ['li'],
};
const PLAIN = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'table', 'ul', 'ol', 'style']);
const ATTRS = new Set(['class', 'style', 'data-block', 'data-each', 'data-if', 'data-band', 'colspan', 'align', 'valign', 'width', 'height']);

const ATTR = /\s+([a-zA-Z-]+)\s*=\s*("[^"<>]*"|'[^'<>]*')/g;
const TOKEN = /<(style)((?:\s+[a-zA-Z-]+\s*=\s*(?:"[^"<>]*"|'[^'<>]*'))*)\s*>([^<]*)<\/style>|<\/([a-zA-Z][a-zA-Z0-9]*)\s*>|<([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z-]+\s*=\s*(?:"[^"<>]*"|'[^'<>]*'))*)\s*(\/?)>|([^<]+)/gy;

function readAttrs(tag: string, source: string): [string, string][] {
  const out: [string, string][] = [];
  for (const [, raw, quoted] of source.matchAll(ATTR)) {
    const name = raw!.toLowerCase();
    const value = quoted!.slice(1, -1);
    if (!ATTRS.has(name) && !(tag === 'img' && (name === 'src' || name === 'alt'))) throw new TemplateError(`The ${name} attribute is not allowed on <${tag}>.`);
    if (out.some(([a]) => a === name)) throw new TemplateError(`<${tag}> has ${name} twice.`);
    // patch.ts finds blocks by this exact spelling.
    if (name.startsWith('data-') && quoted![0] !== '"') throw new TemplateError(`Write ${name} with double quotes.`);
    if (/data-(?:block|each|if|kind|band)/i.test(value)) throw new TemplateError(`${name} on <${tag}> may not contain "data-each" or other template attributes.`);
    out.push([name, value]);
  }
  return out;
}

/** Where an element may sit, so a browser never moves or closes it for us. */
function checkPlace(tag: string, stack: El[]): void {
  const parent = stack[stack.length - 1]?.tag;
  if (!INLINE.has(tag) && !FLOW.has(tag) && !PLAIN.has(tag) && !PARENTS[tag]) throw new TemplateError(`The <${tag}> tag is not allowed.`);
  if (PARENTS[tag] ? !parent || !PARENTS[tag]!.includes(parent) : parent && ONLY[parent]) throw new TemplateError(`<${tag}> is not allowed directly in ${parent ? `<${parent}>` : 'the document'}.`);
  if (tag === 'style' && parent) throw new TemplateError('<style> must be at the top level.');
  if (parent && !INLINE.has(tag) && (INLINE.has(parent) || /^(p|h[1-6])$/.test(parent))) throw new TemplateError(`<${tag}> is not allowed in <${parent}>; only text and inline tags are.`);
  if (/^(small|sup|sub)$/.test(tag) && stack.some((e) => /^(small|sup|sub)$/.test(e.tag))) throw new TemplateError(`<${tag}> may not be inside another small tag.`);
  if (stack.length > 14) throw new TemplateError('Elements are nested too deeply.');
}

export function parseTemplate(html: string): TplNode[] {
  const root: TplNode[] = [];
  const stack: El[] = [];
  const add = (n: TplNode) => { (stack[stack.length - 1]?.children ?? root).push(n); };
  let at = 0;
  while (at < html.length) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(html);
    if (!m) throw new TemplateError(`Can't read the markup near "${html.slice(at, at + 40).replace(/\s+/g, ' ')}". Quote every attribute value, put no "<" or ">" in one, and write no comments.`);
    at = TOKEN.lastIndex;
    const [, style, styleAttrs, css, closing, opening, attrs, selfClose, text] = m;
    if (text !== undefined) {
      const parent = stack[stack.length - 1]?.tag;
      if (text.trim() && (!parent || ONLY[parent])) throw new TemplateError(`The text "${text.trim().slice(0, 30)}" may not sit directly in ${parent ? `<${parent}>` : 'the document'}; put it in an element.`);
      add(text);
    } else if (style) {
      checkPlace('style', stack);
      add({ tag: 'style', attrs: readAttrs('style', styleAttrs!), children: [css!] });
    } else if (closing) {
      const open = stack.pop();
      if (open?.tag !== closing.toLowerCase()) throw new TemplateError(`</${closing}> does not close ${open ? `the open <${open.tag}>` : 'anything'}; close every element in order.`);
    } else {
      const tag = opening!.toLowerCase();
      checkPlace(tag, stack);
      if (selfClose && !VOID.has(tag)) throw new TemplateError(`<${tag}/> is self-closed, which a browser ignores; write <${tag}></${tag}>.`);
      const el: El = { tag, attrs: readAttrs(tag, attrs!), children: [] };
      add(el);
      if (!VOID.has(tag)) stack.push(el);
    }
  }
  if (stack.length) throw new TemplateError(`<${stack[stack.length - 1]!.tag}> is never closed.`);
  return root;
}

/** Calls `visit` for every node, with the elements around it, outermost first. */
export function walk(nodes: TplNode[], visit: (n: TplNode, around: El[]) => void, around: El[] = []): void {
  for (const n of nodes) {
    visit(n, around);
    if (isEl(n)) walk(n.children, visit, [...around, n]);
  }
}

/** Headings beside amounts. "Price", never "Unit price": item.price is the whole line. */
export const LABELS = { item: 'Item', quantity: 'Qty', price: 'Price', manufacturer: 'Manufacturer', model: 'Part no.', tag: 'Tag', description: 'Description', amount: 'Amount' };
const NUMERIC = /^(?:label\.(?:quantity|price|amount)|item\.(?:quantity|price)|row\.amount)$/;

const source = (nodes: TplNode[]): string => nodes.map((n) => (isEl(n) ? source(n.children) : n)).join('');
const hasCondition = (el: El): boolean => el.children.some((c) => isEl(c) && (attr(c, 'data-if') !== undefined || hasCondition(c)));
const isBare = (html: string) => !/<(?:img|hr)\b/.test(html) && !visibleText(html);

const slotsOf = (el: El) => [...source(el.children).matchAll(SLOT)].map((m) => m[1]!);
/** Only numbers, with their unit: words stacked in the same cell read from the left, and the number with them. */
const isNumeric = (el: El) => { const slots = slotsOf(el); return slots.some((p) => NUMERIC.test(p)) && slots.every((p) => NUMERIC.test(p) || p === 'item.unit'); };

/** Headings like {{label.quantity}} over a cell that isn't only numbers. */
function leftHeadings(nodes: TplNode[]): Set<El> {
  const left = new Set<El>();
  walk(nodes, (table) => {
    if (!isEl(table) || table.tag !== 'table') return;
    const rows: El[] = [];
    walk(table.children, (n) => { if (isEl(n) && n.tag === 'tr') rows.push(n); });
    const under = rows.find((r) => attr(r, 'data-each') !== undefined)?.children.filter(isEl);
    for (const row of rows) row.children.filter(isEl).forEach((h, i) => { if (under?.[i] && !isNumeric(under[i]!)) left.add(h); });
  });
  return left;
}

/** Numbers and their headings share a side; !important because the print stylesheet sets one for every cell. */
function alignment(el: El, left: Set<El>): string {
  if (el.tag !== 'td' && el.tag !== 'th') return '';
  return isNumeric(el) && !left.has(el) ? 'text-align:right !important' : slotsOf(el).some((p) => p.startsWith('label.')) ? 'text-align:left !important' : '';
}

/** Only code may write !important, so no rule or child colour of the template's can make a banner unreadable. */
const bandCss = (colours: string[]) => `<style>[data-band]{padding:12px 16px}[data-band],[data-band] *{color:#fff !important;background:transparent !important}${
  colours.map((c) => `[data-band="${c}"]{background:${c} !important}`).join('')}[data-band] img{background:#fff !important;padding:6px !important;box-sizing:border-box !important;max-width:100% !important;min-width:48px !important;object-fit:contain}</style>\n`;

const PART = new RegExp(`${BLOCK_REF.source}|${SLOT.source}`, 'g');

/** The whole document. One pass: a value is written out escaped and never read again as markup or a slot. */
export function renderQuote(template: string, view: ProposalView, locked: Locked): string {
  const write = (nodes: TplNode[], scope: object): string => nodes.map((n) => (isEl(n) ? element(n, scope) : text(n, scope))).join('');
  const nodes = parseTemplate(template);
  const left = leftHeadings(nodes);
  const base = { ...view, label: LABELS };
  // Written text goes in as a mark until tidy is done, so tidy only ever edits what the template itself wrote.
  const kept: string[] = [];
  const keep = (html: string) => (html ? `\ue000${kept.push(html) - 1}\ue001` : '');
  const text = (t: string, scope: object) => t.replace(PART, (_, block?: string, path?: string) =>
    keep(block ? render(locked[block] ?? '', view, {}) : fillSlot(scope, path!, undefined, false)));
  const tagged = (el: El, scope: object, extra = ''): string => {
    const align = alignment(el, left);
    const attrs = el.attrs.filter(([a]) => a !== 'data-each' && a !== 'data-if' && !(align && a === 'align'))
      .map(([a, v]): [string, string] => [a, v.replace(SLOT, (_, path: string) => fillSlot(scope, path, undefined, true))]);
    if (align) {
      const style = attrs.find(([a]) => a === 'style');
      if (style) style[1] = `${style[1].replace(/;\s*$/, '')};${align}`; else attrs.push(['style', align]);
    }
    // No logo: no <img>, rather than a broken one.
    if (el.tag === 'img' && !attrs.find(([a]) => a === 'src')?.[1]) return '';
    const q = (v: string) => (v.includes('"') ? `'${v}'` : `"${v}"`);
    const open = `<${el.tag}${attrs.map(([a, v]) => ` ${a}=${q(v)}`).join('')}${extra}>`;
    if (VOID.has(el.tag)) return open;
    if (el.tag === 'style') return `${open}${el.children[0]}</style>`;
    const inner = tidy(el, write(el.children, scope));
    return inner === null ? '' : `${open}${inner}</${el.tag}>`;
  };
  /** What empty values leave behind goes too: their line breaks, the elements that held only them, a heading over nothing. */
  const tidy = (el: El, html: string): string | null => {
    const inline = INLINE.has(el.tag);
    const out = html.replace(/<br>(?:\s*<br>)+/g, '<br>');
    if (inline) return hasCondition(el) && isBare(out) ? null : out;
    const body = out.replace(/^(?:\s*<br>)+\s*|\s*(?:<br>\s*)+$/g, '');
    if (/^(?:p|div|li|ul|ol|h[1-6]|blockquote)$/.test(el.tag) && hasCondition(el) && isBare(body)) return null;
    if (el.tag === 'section' && !attr(el, 'data-band') && hasCondition(el) && isBare(body.replace(/<(h[2-6])\b[^>]*>[\s\S]*?<\/\1>/g, ''))) return null;
    return body;
  };
  const element = (el: El, scope: object): string => {
    const condition = attr(el, 'data-if');
    if (condition && !fillSlot(scope, condition, undefined, true)) return '';
    // Headings over an empty list would promise products.
    if (attr(el, 'data-block') === 'items' && !view.itemOrder.length) return '';
    const each = attr(el, 'data-each');
    if (each === 'items') return view.itemOrder.map((id) => tagged(el, { ...base, item: view.items[id] })).join('\n');
    if (each === 'pricing') return (view.pricing.rows ?? []).map((row) => tagged(el, { ...base, row }, ` data-kind="${row.kind}"`)).join('\n');
    return tagged(el, scope);
  };
  const bands = [...new Set(nodes.flatMap((n) => (isEl(n) && attr(n, 'data-band')) || []))];
  return ((bands.length ? bandCss(bands) : '') + write(nodes, base)).replace(/\ue000(\d+)\ue001/g, (_, i: string) => kept[Number(i)]!);
}

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™',
};
const char = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ');
/** Character references as the reader sees them; `unknown` hears about names not on the short list. */
export const decode = (s: string, unknown?: (name: string) => void): string => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]*));?/gi, (whole, hex?: string, dec?: string, name?: string) => {
  if (hex) return char(parseInt(hex, 16));
  if (dec) return char(Number(dec));
  if (name! in NAMED && whole.endsWith(';')) return NAMED[name!]!;
  // "R&D" is just text, but a browser reads these old names even without the semicolon.
  if (whole.endsWith(';') || /^(?:frac|sup|shy|cent|pound|yen)/.test(name!)) unknown?.(name!);
  return whole;
});

/** What a reader sees of a page: inline tags join, everything else separates. */
export const visibleText = (html: string): string => decode(html.replace(/<style\b[^>]*>[^<]*<\/style>/gi, ' ')
  .replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)[^>]*>/g, (_, tag: string) => (INLINE.has(tag.toLowerCase()) && !/^(br|img)$/i.test(tag) ? '' : ' '))).replace(/\s+/g, ' ').trim();

/** A saved document as it was written: a quote's view_snapshot holds its closing text, and only the logo is put back. */
export function renderSaved(template: string, snapshot: ProposalView & { locked: Locked }, logo: string): string {
  const { locked, ...rest } = snapshot;
  const view = { ...rest, company: { ...rest.company, logo: rest.company.logo && logo } };
  return view.pricing.rows ? renderQuote(template, view, locked) : render(template, view, locked);
}
