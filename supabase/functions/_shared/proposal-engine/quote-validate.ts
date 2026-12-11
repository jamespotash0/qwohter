// The contract for a quote template. The rules catch what a later price or product change could break;
// the rendered checks at the end look at what the customer would actually see.
import { lockedBlockErrors } from '../proposal-setup/tools.ts';
import { LABEL_SLOTS, aloneErrors, headingErrors, rowWordErrors } from './quote-amounts.ts';
import { headingScope } from './quote-headings.ts';
import { cssErrors, luminance } from './quote-css.ts';
import { type El, INLINE, TemplateError, type TplNode, attr, decode, isEl, parseTemplate, renderQuote, visibleText, walk } from './repeat.ts';
import { BLOCK_REF, SLOT } from './slots.ts';
import type { KitTerms, Locked, LockedEdit, ProposalView } from './types.ts';

/** Slots by scope; true = may be '', so it needs a data-if around it.
 *  info.estimatedDueDate is left out: it is the bid's own deadline, and on a document it reads as a promised date. */
const DOC_SLOTS: Record<string, boolean> = {
  'company.name': false, 'company.address': true, 'company.phone': true, 'company.fax': true, 'company.website': true, 'company.contactName': true, 'company.contactEmail': true, 'proposal.number': false, 'proposal.date': false,
  'info.projectName': true, 'info.jobLocation': true, 'info.clientName': true, 'info.clientCompany': true, 'info.clientAddress': true, 'terms.summary': true,
};
const ITEM_SLOTS: Record<string, boolean> = {
  'item.name': false, 'item.quantity': false, 'item.unit': true, 'item.manufacturer': true, 'item.model': true, 'item.options': true, 'item.tag': true, 'item.price': true,
};
const ROW_SLOTS: Record<string, boolean> = { 'row.label': false, 'row.amount': false };
const covers = (condition: string, path: string) => condition === path || (path === 'item.price' && condition === 'pricing.itemPrices');
const CONDITIONS = new Set([...Object.keys(DOC_SLOTS), 'company.logo', 'pricing.itemPrices']);

const has = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);

const INVISIBLE = /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]|[\u{e0000}-\u{e0fff}]/u;

const WORDS = 'two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|half|quarter|dozen|percent|dollar';
const UNITS = 'dollar|cent|percent|second|minute|hour|day|week|weekend|month|quarter|year|unit|piece|each|ea|set|pair|lot|box|case|item|foot|feet|inch|inche|yard|meter|gallon|pound|time';
const TYPED_NUMBER = new RegExp(`\\p{N}|[$€£¥]|\\b(?:${WORDS}|zero|nil|couple)s?\\b|\\bone[\\s-]+(?:[a-z]+[\\s-]+){0,3}(?:${UNITS})s?\\b`, 'giu');
const ROMAN = /\b[IVX]{2,}\b/g;

// A charge, tax or term can change with no model call, so prose that says anything about one could become false.
const CLAIMS = new RegExp(`\\b(?:${[
  'tax(?:es|ed|able)?', 'vat', 'gst', 'freight', 'ship(?:s|ped|ping|ments?)?', 'deliver\\w*', 'discount\\w*', '(?<!\\bfeel )free', 'complimentary', 'gratis', 'waive[ds]?', 'surcharges?', 'fees?', 'extra',
  '(?:no|without|additional|added)\\s+(?:[a-z]+\\s+)?(?:charges?|costs?)', 'includ\\w*', 'inclusi\\w*', 'exclud\\w*', 'exclusi\\w*', 'by\\s+(?:the\\s+)?(?:others?|owners?|customer|client|general contractor|gc)',
  '(?:sub)?totals?', 'deposits?', 'balances?', 'unit\\s+(?:prices?|costs?)', 'per\\s+(?:unit|item|piece|each)',
  '(?:second|minute|hour|day|week|month|year|decade)s?', 'hourly', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'annual(?:ly)?',
].join('|')})\\b`, 'giu');
// Ordinary sentences the word lists above would refuse. Whole phrases only; the words stay refused anywhere else.
const PLAIN_PHRASES = /\b(?:have\s+a\s+great\s+day|second\s+to\s+none|total\s+satisfaction|for\s+many\s+years|delivering\s+(?:quality|excellence|results|service))\b/giu;
// Whether install is in scope can change with the labor charge, so only the dealer's trade description may name it.
const INSTALL_OK = /\b(?:furnish(?:ed)?|supply|supplied)\s+and\s+install(?:ed)?\b|\b(?:furnishing|supplying)\s+and\s+installing\b|\binstallers?\b/giu;
const INSTALL = /\binstall\w*|\b(?:materials?|supply)[\s-]+only\b/giu;
// Above the product table these would read as its headings.
const ITEM_HEADING = /\b(?:prices?|qty|quantit(?:y|ies)|amounts?|costs?|each)\b/giu;

/** The words the model typed, as a reader would join them. Slots count as `slot`; locked text isn't the model's. */
export function wording(nodes: TplNode[], slot = ' '): string {
  let out = '';
  const go = (list: TplNode[]) => {
    for (const n of list) {
      if (!isEl(n)) { out += n.replace(BLOCK_REF, ' ').replace(SLOT, slot); continue; }
      if (n.tag === 'style') continue;
      const gap = INLINE.has(n.tag) && n.tag !== 'br' && n.tag !== 'img' ? '' : ' ';
      out += gap;
      if (n.tag === 'img') out += (attr(n, 'alt') ?? '').replace(SLOT, slot);
      go(n.children);
      out += gap;
    }
  };
  go(nodes);
  return decode(out).normalize('NFC');
}

function proseErrors(nodes: TplNode[], source: string): string[] {
  const errors: string[] = [];
  const raw = source.replace(/<style\b[^>]*>[^<]*<\/style>/gi, '');
  const decoded = decode(raw, (name) => errors.push(`Write the character itself instead of &${name};.`));
  if (INVISIBLE.test(decoded)) errors.push('The text contains an invisible character.');
  if (/\{\{|\}\}/.test(decoded.replace(BLOCK_REF, '').replace(SLOT, ''))) errors.push('A {{…}} is not a slot or a locked block; there are no other template commands.');
  const say = (text: string, pattern: RegExp, message: (word: string) => string) => {
    for (const m of text.matchAll(pattern)) {
      const near = text.slice(Math.max(0, m.index - 30), m.index + 30).replace(/\s+/g, ' ').trim();
      if (errors.length < 12) errors.push(`${message(m[0])} (near "…${near}…")`);
    }
  };
  for (const said of new Set([wording(nodes), wording(nodes, '')])) {
    const text = said.replace(PLAIN_PHRASES, ' ');
    for (const p of [TYPED_NUMBER, ROMAN]) say(text, p, (w) => `Typed number "${w}". Amounts, durations, percentages and counts are never typed; leave it out.`);
    say(text.replace(INSTALL_OK, ' '), INSTALL, (w) => `"${w}" may not be in prose: whether installation or labor is in the price is shown by code. Only "furnish and install" or "supply and install" may be written.`);
    say(text, CLAIMS, (w) => `"${w}" may not be in prose: charges, taxes, what is included and time are shown by code or the locked text. Leave the sentence out or reword it.`);
  }
  return errors;
}

function slotErrors(text: string, around: El[], inAttr: string | null): string[] {
  const errors: string[] = [];
  const each = around.map((e) => attr(e, 'data-each')).find(Boolean);
  const conditions = around.map((e) => attr(e, 'data-if')).filter((c): c is string => !!c);
  const allowed = each === 'pricing' ? ROW_SLOTS : each === 'items' ? ITEM_SLOTS : DOC_SLOTS;
  const inHeading = !each && around.some((e) => e.tag === 'table') && /^(items|pricing)$/.test(attr(around[0]!, 'data-block') ?? '');
  for (const [, path, filter] of text.replace(BLOCK_REF, '').matchAll(SLOT)) {
    if (filter !== undefined) errors.push(`{{${path}|${filter}}} uses a filter; slots have none.`);
    if ((path === 'company.logo' && inAttr === 'src') || (inHeading && LABEL_SLOTS.has(path!))) continue;
    if (!has(allowed, path!)) {
      errors.push(has(ITEM_SLOTS, path!) || has(ROW_SLOTS, path!) ? `{{${path}}} works only inside its own data-each element.` : `{{${path}}} is not a slot you can use${each ? ` in the ${each} row` : ' here'}.`);
    } else if (allowed[path!] && !conditions.some((c) => covers(c, path!))) {
      errors.push(`{{${path}}} may be empty: put it, with its label, inside an element with data-if="${path}".`);
    }
  }
  if (inAttr === null) errors.push(...aloneErrors(text, around));
  return errors;
}

/** Enough of an element's source to see what it holds. */
const inner = (el: El): string => el.children.map((c) => (isEl(c) ? `${c.attrs.map(([a]) => a).join(' ')} ${inner(c)}` : c)).join(' ');
const withoutTables = (nodes: TplNode[]): TplNode[] => nodes.filter((n) => !isEl(n) || (n.tag !== 'table' && attr(n, 'data-each') === undefined)).map((n) => (isEl(n) ? { ...n, children: withoutTables(n.children) } : n));

function elementErrors(el: El, around: El[]): string[] {
  const errors: string[] = [];
  const inRepeat = around.map((e) => attr(e, 'data-each')).find(Boolean);
  const self = [...around, el];
  for (const [name, value] of el.attrs) {
    if (name === 'src' && !/^\{\{\s*company\.logo\s*\}\}$/.test(value)) errors.push('The only image allowed is src="{{company.logo}}".');
    else if (name !== 'src' && name !== 'alt' && value.includes('{{')) errors.push(`A slot may not be used in the ${name} attribute.`);
    else errors.push(...slotErrors(value, self, name));
    if (/^(width|height)$/.test(name) && !(/^\d{1,3}%$/.test(value) ? parseInt(value) >= 3 && parseInt(value) <= 100 : /^\d{2,3}$/.test(value) && Number(value) >= 16 && Number(value) <= 760)) errors.push(`${name}="${value}" is too small or too large.`);
    if (name === 'colspan' && !/^[1-9]$/.test(value)) errors.push('colspan must be a single digit.');
  }
  const block = attr(el, 'data-block');
  if (!around.length && block === undefined) errors.push(`Every top-level element needs a data-block; <${el.tag}> has none.`);
  if (around.length && block !== undefined) errors.push(`data-block="${block}" is not at the top level.`);

  const band = attr(el, 'data-band');
  if (band !== undefined) {
    if (around.length) errors.push('data-band works only on a top-level element.');
    if (!/^#[0-9a-f]{6}$/i.test(band)) errors.push('Write data-band as "#rrggbb".');
    // White on it must reach 4.5:1.
    else if (1.05 / (luminance(band.toLowerCase())! + 0.05) < 4.5) errors.push(`data-band="${band}" is too light: white text on it doesn't reach 4.5:1. Use a darker shade.`);
    if (/data-each|\{\{\s*block:/.test(inner(el))) errors.push('A data-band element may not hold a data-each row or locked text.');
  }
  if (!around.length && /^(items|pricing)$/.test(block ?? '')) errors.push(...headingErrors(el));
  if (!around.length && block === 'items') {
    for (const [word] of wording(withoutTables(el.children)).matchAll(ITEM_HEADING)) errors.push(`"${word}" above the product list would read as a heading for it; the headings are code's.`);
  }

  const condition = attr(el, 'data-if');
  if (condition !== undefined) {
    const ofItem = has(ITEM_SLOTS, condition);
    if (!(ofItem ? inRepeat === 'items' : CONDITIONS.has(condition))) errors.push(`data-if="${condition}" is not a value it can test here.`);
    if (ofItem && /^(td|th)$/.test(el.tag)) errors.push(`A table cell may not come and go by item: put data-if="${condition}" on a <span> inside the cell.`);
  }

  const each = attr(el, 'data-each');
  if (each !== undefined) {
    if (each !== 'items' && each !== 'pricing') errors.push(`data-each="${each}" is unknown; use "items" or "pricing".`);
    if (inRepeat) errors.push('Repeats do not nest: one data-each is inside another.');
    if (!/^(tr|div|section|article|li|p)$/.test(el.tag)) errors.push(`data-each may not be on <${el.tag}>; use a <tr>, <li>, <div> or <p>.`);
    if (!around.length) errors.push(`Put the data-each="${each}" element inside <section data-block="${each}">, not on it.`);
    else if (attr(around[0]!, 'data-block') !== each) errors.push(`data-each="${each}" must be in the block data-block="${each}".`);
    if (self.some((e) => attr(e, 'data-if') !== undefined)) errors.push(`data-each="${each}" may not have data-if on it or around it: every row must show.`);
    if (around.some((e) => e.tag === 'thead' || e.tag === 'tfoot')) errors.push('data-each may not be in <thead> or <tfoot>, which print on every page; use <tbody>.');

    let inside = '';
    const loose = new Set<string>();
    walk(el.children, (n, within) => {
      if (isEl(n)) return;
      inside += n;
      if (within.some((e) => attr(e, 'data-if') !== undefined)) for (const m of n.matchAll(SLOT)) loose.add(m[1]!);
    });
    const used = [...inside.matchAll(SLOT)].map((m) => m[1]!);
    for (const must of each === 'pricing' ? ['row.label', 'row.amount'] : ['item.name']) {
      if (used.filter((p) => p === must).length !== 1 || loose.has(must)) errors.push(`{{${must}}} must be in the data-each="${each}" element exactly once, with no data-if around it.`);
    }
    if (each === 'items') errors.push(...rowWordErrors(wording(el.children)));
    if (each === 'pricing') {
      if (used.indexOf('row.label') > used.indexOf('row.amount')) errors.push('{{row.label}} must come before {{row.amount}}.');
      if (/[\p{L}\p{N}]/u.test(wording(el.children))) errors.push('A price row may hold no words of its own; {{row.label}} says what it is.');
    }
  }
  return errors;
}

function lockedPlaceErrors(text: string, around: El[], locked: Locked): string[] {
  const parent = around[around.length - 1];
  return [...text.matchAll(BLOCK_REF)].flatMap(([, name]) => {
    if (!has(locked, name!)) return [`Unknown locked block {{block:${name}}}.`];
    const bad = !parent || INLINE.has(parent.tag) || /^(p|h[1-6])$/.test(parent.tag)
      || around.some((e) => attr(e, 'data-if') !== undefined || attr(e, 'data-each') !== undefined || /^(thead|tfoot)$/.test(e.tag) || attr(e, 'data-block') === 'items');
    return bad ? [`{{block:${name}}} must sit directly in a section, div or cell of its own block, not in a paragraph, a repeat, the items block or a data-if.`] : [];
  });
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Each part once found, the next must come after it. */
function inOrder(text: string, parts: string[]): string | null {
  let at = 0;
  for (const p of parts.map(squash)) {
    const i = text.indexOf(p, at);
    if (i < 0) return p;
    at = i + p.length;
  }
  return null;
}

/** The view with every item, row and locked block renamed to a unique mark, and optional values all set or all empty. */
function probe(view: ProposalView, locked: Locked, full: boolean) {
  const opt = full ? 'xx' : '';
  const ids = ['a', 'b', 'c'];
  const rows = (['section', 'section', 'subtotal', 'tax', 'total'] as const).map((kind, i) => ({ kind, label: `qlabel${i}q`, amount: `qamount${i}q` }));
  const blank = (o: Record<string, string>) => Object.fromEntries(Object.keys(o).map((k) => [k, opt]));
  const v = {
    ...view, company: { ...blank(view.company), name: 'xx' }, proposal: { number: 'xx', date: 'xx', validUntil: opt }, info: blank(view.info), terms: { ...blank(view.terms as never), summary: opt },
    itemOrder: ids, items: Object.fromEntries(ids.map((id) => [id, { ...blank(view.items[id] as never ?? {}), name: `qitem${id}q`, quantity: 'xx', unit: opt, manufacturer: opt, model: opt, options: opt, tag: opt, price: opt }])),
    itemCount: { words: 'xx' }, pricing: { ...view.pricing, total: 'xx', rows, itemPrices: opt },
  } as unknown as ProposalView;
  return { view: v, locked: Object.fromEntries(Object.keys(locked).map((n, i) => [n, `<p>qlocked${i}q</p>`])), items: ids.map((id) => `qitem${id}q`), rows: rows.flatMap((r) => [r.label, r.amount]), blocks: Object.keys(locked).map((_, i) => `qlocked${i}q`) };
}

/** Cells per row must agree in a table that holds a repeat, or amounts land under the wrong heading. */
function unevenColumns(html: string): boolean {
  let uneven = false;
  walk(parseTemplate(html.replace(/ data-kind="\w+"/g, '').replace(/^<style>[^<]*<\/style>\n/, '')), (n, around) => {
    if (!isEl(n) || n.tag !== 'table' || !/^(items|pricing)$/.test(attr(around[0] ?? n, 'data-block') ?? '')) return;
    const trs = n.children.filter(isEl).flatMap((c) => (c.tag === 'tr' ? [c] : c.children.filter(isEl).filter((r) => r.tag === 'tr')));
    const widths = trs.map((r) => r.children.filter(isEl)).filter((cells) => cells.length > 1).map((cells) => cells.reduce((sum, c) => sum + Number(attr(c, 'colspan') ?? 1), 0));
    if (new Set(widths).size > 1) uneven = true;
  });
  return uneven;
}

function renderedErrors(template: string, view: ProposalView, locked: Locked): string[] {
  const errors: string[] = [];
  for (const full of [true, false]) {
    const p = probe(view, locked, full);
    const html = renderQuote(template, p.view, p.locked);
    const text = visibleText(html);
    for (const [what, marks] of [['item', p.items], ['price row', p.rows], ['locked block', p.blocks]] as const) {
      const once = marks.every((m) => text.split(m).length === 2);
      if (!once || (what !== 'locked block' && inOrder(text, [...marks]))) errors.push(`Not every ${what} shows exactly once and in order.`);
    }
  }
  // The real one, as the customer gets it. Closing text is the kit's own markup, so only its place is kept for the column check.
  const text = visibleText(renderQuote(template, view, locked));
  if (unevenColumns(renderQuote(template, view, {}))) errors.push('The rows of the items or pricing table have different numbers of columns.');
  const missing = inOrder(text, view.itemOrder.map((id) => view.items[id]!.name)) ?? inOrder(text, (view.pricing.rows ?? []).flatMap((r) => [r.label, r.amount]));
  if (missing) errors.push(`"${missing}" is missing from the finished document.`);
  return errors;
}

export function validateQuote(template: string, view: ProposalView, locked: Locked): string[] {
  let nodes: TplNode[];
  try { nodes = parseTemplate(template); } catch (e) {
    if (e instanceof TemplateError) return [e.message];
    throw e;
  }
  const beside = headingScope(nodes);
  const errors = [...cssErrors(template), ...beside.errors, ...proseErrors(beside.nodes, template)];
  const each: string[] = [];
  walk(nodes, (n, around) => {
    if (isEl(n)) {
      errors.push(...elementErrors(n, around));
      each.push(...[attr(n, 'data-each')].filter((x): x is string => !!x));
    } else if (around[around.length - 1]?.tag !== 'style') errors.push(...slotErrors(n, around, null), ...lockedPlaceErrors(n, around, locked));
    else if (n.includes('{{')) errors.push('CSS may not use a slot.');
  });
  for (const kind of ['items', 'pricing']) if (each.filter((x) => x === kind).length !== 1) errors.push(`The template needs exactly one data-each="${kind}" element.`);
  const ids = nodes.filter(isEl).map((e) => attr(e, 'data-block') ?? '');
  for (const id of new Set(ids)) {
    if (!/^[\w-]+$/.test(id)) errors.push(`Block id "${id}" may only use letters, digits, "_" and "-".`);
    if (ids.filter((x) => x === id).length > 1) errors.push(`duplicate block id "${id}".`);
  }
  for (const name of Object.keys(locked)) {
    const n = [...template.matchAll(BLOCK_REF)].filter((m) => m[1] === name).length;
    if (n !== 1) errors.push(`Locked block {{block:${name}}} must appear exactly once (found ${n}).`);
  }
  if ([...template.matchAll(SLOT)].filter((m) => m[1] === 'terms.summary').length > 1) errors.push('{{terms.summary}} may appear only once.');
  return [...new Set(errors.length ? errors : renderedErrors(template, view, locked))];
}

const COUNT_WORDS = `one|${WORDS}|zero|twice|double|triple`;
const LOCKED_VALUE = new RegExp(`\\{\\{\\s*([\\w.-]+)[^}]*\\}\\}|[$€£¥]?\\s*\\p{N}+(?:[.,:/]\\p{N}+)*(?:\\s*%)?(?:[\\s)-]+(?:(?:business|calendar|working|per|a|each|every)\\s+)?(?:${UNITS})s?\\b)?|\\b(?:${COUNT_WORDS})s?\\b(?:[\\s-]+(?:${UNITS})s?\\b)?`, 'giu');
/** Every figure and slot in order, with the unit it counts, so "30 days" can't become "30 months" or trade places with "1.5%". */
const valuesOf = (html: string) => [...visibleText(html).matchAll(LOCKED_VALUE)].map((m) => m[0].toLowerCase().replace(/[\s)-]+/g, ' ').trim());
const blanksOf = (html: string) => [...visibleText(html).matchAll(/([\p{L}\p{N}]+)[^\p{L}\p{N}_]*_{4,}/gu)].map((m) => m[1]!.toLowerCase());

export const NUMBERS_NOTE = 'I left the numbers as they were: I change a number only when your request gives the new figure.';

/** The figures a request states, as written: "30%", "Net 30" and "30 days" all give "30". */
const statedIn = (text: string) => new Set([...text.matchAll(/\p{N}+(?:[.,]\p{N}+)*/gu)].map((m) => m[0].replace(/,(?=\p{N}{3})/gu, '')));
const figureOf = (value: string) => /\p{N}+(?:[.,]\p{N}+)*/u.exec(value)?.[0]?.replace(/,(?=\p{N}{3})/gu, '');

/**
 * Does a requested edit keep the slots, signature blanks and figures of the text it replaces? A figure may change,
 * appear or go only when the dealer's request states it; the others stay, in order, with their units.
 */
export function keepsValues(edit: LockedEdit, current: Locked, instruction = ''): boolean {
  if (!(edit.name in current)) return true;
  const before = valuesOf(current[edit.name]!);
  const after = valuesOf(edit.html);
  if (blanksOf(edit.html).join('|') !== blanksOf(current[edit.name]!).join('|')) return false;
  const slots = (v: string[]) => v.filter((x) => x.startsWith('{{')).join('|');
  if (slots(after) !== slots(before)) return false;
  const stated = statedIn(instruction);
  const given = (v: string) => { const n = figureOf(v); return !!n && stated.has(n); };
  // Walk both in order: matching values pair up; a value only one side has must be one the dealer gave.
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && before[i] === after[j]) { i++; j++; continue; }
    if (j < after.length && given(after[j]!)) {
      // A stated figure replaces the one in its place, unless that one still comes later.
      if (i < before.length && !after.slice(j + 1).includes(before[i]!)) i++;
      j++;
      continue;
    }
    if (i < before.length && given(before[i]!)) { i++; continue; }
    return false;
  }
  return true;
}

type AskedTerms = { depositPct?: number | null; validityDays?: number | null; paymentTerms?: string | null };

/** This quote's own terms after a request: a figure is taken only when the dealer's words state it, and code works out the rest. */
export function termsAsked(asked: AskedTerms | undefined, own: KitTerms, now: KitTerms, instruction: string): { own: KitTerms; refused: boolean } {
  const stated = statedIn(instruction);
  const next = { ...own };
  let refused = false;
  const { depositPct: d, validityDays: v, paymentTerms: p } = asked ?? {};
  if (d != null && d !== now.depositPct) {
    if (d >= 0 && d <= 100 && stated.has(String(d))) next.depositPct = d; else refused = true;
  }
  if (v != null && v !== now.validityDays) {
    if (Number.isInteger(v) && v >= 1 && v <= 365 && stated.has(String(v))) next.validityDays = v; else refused = true;
  }
  const text = p?.trim();
  if (p != null && text !== (now.paymentTerms ?? '')) {
    const before = statedIn(now.paymentTerms ?? '');
    if (text && text.length <= 200 && [...statedIn(text)].every((n) => before.has(n) || stated.has(n))) next.paymentTerms = text; else refused = true;
  }
  return { own: next, refused };
}

export function quoteLockedErrors(edits: LockedEdit[], current: Locked): string[] {
  return edits.flatMap((e) => {
    if (!has(current, e.name)) return [`There is no locked block "${e.name}" to change.`];
    const errors = lockedBlockErrors(e.name, e.html);
    if (!visibleText(e.html)) errors.push('It may not be empty.');
    if (!e.reason.trim()) errors.push('Say why it changed in its "reason".');
    if (INVISIBLE.test(decode(e.html))) errors.push('It contains an invisible character.');
    // Wrapped, because locked text may start with bare words; an unclosed tag would spill into the rest of the document.
    try { parseTemplate(`<div>${e.html}</div>`); } catch (x) { errors.push(x instanceof TemplateError ? x.message : String(x)); }
    return errors.map((m) => `Locked block "${e.name}": ${m}`);
  });
}
