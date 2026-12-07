// The quote template language: a strict parser, and code that writes every item and price row.
// data-each="items" | "pricing" repeats its element; data-if="<path>" leaves its element out when the value is ''.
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
const ATTRS = new Set(['class', 'style', 'data-block', 'data-each', 'data-if', 'colspan', 'align', 'valign', 'width', 'height']);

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
    if (/data-(?:block|each|if|kind)/i.test(value)) throw new TemplateError(`${name} on <${tag}> may not contain "data-each" or other template attributes.`);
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

const PART = new RegExp(`${BLOCK_REF.source}|${SLOT.source}`, 'g');

/** The whole document. One pass: a value is written out escaped and never read again as markup or a slot. */
export function renderQuote(template: string, view: ProposalView, locked: Locked): string {
  const write = (nodes: TplNode[], scope: object): string => nodes.map((n) => (isEl(n) ? element(n, scope) : text(n, scope))).join('');
  const text = (t: string, scope: object) => t.replace(PART, (_, block?: string, path?: string, filter?: string) =>
    (block ? render(locked[block] ?? '', view, {}) : fillSlot(scope, path!, filter, false)));
  const tagged = (el: El, scope: object, extra = ''): string => {
    const attrs = el.attrs.filter(([a]) => a !== 'data-each' && a !== 'data-if')
      .map(([a, v]) => [a, v.replace(SLOT, (_, path: string, filter?: string) => fillSlot(scope, path, filter, true))] as const);
    // No logo: no <img>, rather than a broken one.
    if (el.tag === 'img' && !attrs.find(([a]) => a === 'src')?.[1]) return '';
    const q = (v: string) => (v.includes('"') ? `'${v}'` : `"${v}"`);
    const open = `<${el.tag}${attrs.map(([a, v]) => ` ${a}=${q(v)}`).join('')}${extra}>`;
    return VOID.has(el.tag) ? open : `${open}${el.tag === 'style' ? el.children[0] : write(el.children, scope)}</${el.tag}>`;
  };
  const element = (el: El, scope: object): string => {
    const condition = attr(el, 'data-if');
    if (condition && !fillSlot(scope, condition, undefined, true)) return '';
    // Headings over an empty list would promise products.
    if (attr(el, 'data-block') === 'items' && !view.itemOrder.length) return '';
    const each = attr(el, 'data-each');
    if (each === 'items') return view.itemOrder.map((id) => tagged(el, { ...view, item: view.items[id] })).join('\n');
    if (each === 'pricing') return (view.pricing.rows ?? []).map((row) => tagged(el, { ...view, row }, ` data-kind="${row.kind}"`)).join('\n');
    return tagged(el, scope);
  };
  return write(parseTemplate(template), view);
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
