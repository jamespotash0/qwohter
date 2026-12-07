// The contract for a quote template. The rules catch what a later price or product change could break;
// the rendered checks at the end look at what the customer would actually see.
import { lockedBlockErrors } from '../proposal-setup/tools.ts';
import { cssErrors } from './quote-css.ts';
import { type El, INLINE, TemplateError, type TplNode, attr, decode, isEl, parseTemplate, renderQuote, visibleText, walk } from './repeat.ts';
import { BLOCK_REF, SLOT } from './slots.ts';
import type { Locked, LockedEdit, ProposalView } from './types.ts';

/** Slots by scope; true = may be '', so it needs a data-if around it.
 *  info.estimatedDueDate is left out: it is the bid's own deadline, and on a document it reads as a promised date. */
const DOC_SLOTS: Record<string, boolean> = {
  'company.name': false, 'company.address': true, 'company.phone': true, 'company.fax': true, 'company.website': true,
  'proposal.number': false, 'proposal.date': false, 'proposal.validUntil': true,
  'info.projectName': true, 'info.jobLocation': true, 'info.clientName': true, 'info.clientCompany': true,
  'itemCount.words': true, 'pricing.total': false,
  'terms.depositPct': true, 'terms.depositAmount': true, 'terms.balanceAmount': true, 'terms.validityDays': true, 'terms.paymentTerms': true,
};
const ITEM_SLOTS: Record<string, boolean> = {
  'item.name': false, 'item.quantity': false, 'item.unit': true, 'item.manufacturer': true, 'item.model': true, 'item.options': true, 'item.tag': true, 'item.price': true,
};
const ROW_SLOTS: Record<string, boolean> = { 'row.label': false, 'row.amount': false };
// Values that are set or empty together, so one condition covers them.
const TOGETHER = [['terms.depositPct', 'terms.depositAmount', 'terms.balanceAmount'], ['terms.validityDays', 'proposal.validUntil'], ['item.price', 'pricing.itemPrices']];
const covers = (condition: string, path: string) => condition === path || TOGETHER.some((g) => g.includes(condition) && g.includes(path));
const CONDITIONS = new Set([...Object.keys(DOC_SLOTS), 'company.logo', 'pricing.itemPrices']);

const has = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);

const FILTER = /^(a|count:[a-z]+)$/;
const INVISIBLE = /[­͏؜ᅟᅠ឴឵᠎​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ]|[\u{e0000}-\u{e0fff}]/u;

const WORDS = 'two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|half|quarter|dozen|percent|dollar';
const UNITS = 'dollar|cent|percent|second|minute|hour|day|week|weekend|month|quarter|year|unit|piece|each|ea|set|pair|lot|box|case|item|foot|feet|inch|inche|yard|meter|gallon|pound|time';
const TYPED_NUMBER = new RegExp(`\\p{N}|[$€£¥]|\\b(?:${WORDS})s?\\b|\\bone[\\s-]+(?:[a-z]+[\\s-]+)?(?:${UNITS})s?\\b`, 'giu');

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
  for (const text of new Set([wording(nodes), wording(nodes, '')])) {
    for (const m of text.matchAll(TYPED_NUMBER)) {
      const near = text.slice(Math.max(0, m.index - 30), m.index + 30).replace(/\s+/g, ' ').trim();
      errors.push(`Typed number "${m[0]}" near "…${near}…". Use a slot or leave it out; amounts, durations, percentages and counts are never typed.`);
      if (errors.length > 12) return errors;
    }
  }
  return errors;
}

function slotErrors(text: string, around: El[], inAttr: string | null): string[] {
  const errors: string[] = [];
  const each = around.map((e) => attr(e, 'data-each')).find(Boolean);
  const conditions = around.map((e) => attr(e, 'data-if')).filter((c): c is string => !!c);
  const allowed: Record<string, boolean> = each === 'pricing' ? ROW_SLOTS : each === 'items' ? { ...DOC_SLOTS, ...ITEM_SLOTS } : DOC_SLOTS;
  for (const [, path, filter] of text.replace(BLOCK_REF, '').matchAll(SLOT)) {
    if (filter !== undefined && !FILTER.test(filter)) errors.push(`{{${path}|${filter}}} uses an unknown filter; use |a or |count:<unit>.`);
    if (path === 'company.logo' && inAttr === 'src') continue;
    if (!has(allowed, path!)) {
      errors.push(has(ITEM_SLOTS, path!) || has(ROW_SLOTS, path!) ? `{{${path}}} works only inside its own data-each element.` : `{{${path}}} is not a slot you can use${each === 'pricing' ? ' on a price row' : ''}.`);
    } else if (allowed[path!] && !conditions.some((c) => covers(c, path!))) {
      errors.push(`{{${path}}} may be empty: put it, with its label, inside an element with data-if="${path}".`);
    }
  }
  return errors;
}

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

  const condition = attr(el, 'data-if');
  if (condition !== undefined) {
    const ofItem = has(ITEM_SLOTS, condition);
    if (!(ofItem ? inRepeat === 'items' : CONDITIONS.has(condition))) errors.push(`data-if="${condition}" is not a value it can test here.`);
    if (ofItem && /^(td|th)$/.test(el.tag)) errors.push(`A table cell may not come and go by item, or the columns shift: put data-if="${condition}" on a <span> inside the cell.`);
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
    ...view, company: { ...blank(view.company), name: 'xx' }, proposal: { number: 'xx', date: 'xx', validUntil: opt }, info: blank(view.info), terms: blank(view.terms),
    itemOrder: ids, items: Object.fromEntries(ids.map((id) => [id, { ...blank(view.items[id] as never ?? {}), name: `qitem${id}q`, quantity: 'xx', unit: opt, manufacturer: opt, model: opt, options: opt, tag: opt, price: opt }])),
    itemCount: { words: 'xx' }, pricing: { ...view.pricing, total: 'xx', rows, itemPrices: opt },
  } as unknown as ProposalView;
  return { view: v, locked: Object.fromEntries(Object.keys(locked).map((n, i) => [n, `<p>qlocked${i}q</p>`])), items: ids.map((id) => `qitem${id}q`), rows: rows.flatMap((r) => [r.label, r.amount]), blocks: Object.keys(locked).map((_, i) => `qlocked${i}q`) };
}

/** Cells per row must agree in a table that holds a repeat, or amounts land under the wrong heading. */
function unevenColumns(html: string): boolean {
  let uneven = false;
  walk(parseTemplate(html.replace(/ data-kind="\w+"/g, '')), (n, around) => {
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
    if (unevenColumns(html)) errors.push('The rows of the items or pricing table have different numbers of columns; give each heading cell and row cell the same data-if.');
  }
  // The real one, as the customer gets it.
  const text = visibleText(renderQuote(template, view, locked));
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
  const errors = [...cssErrors(template), ...proseErrors(nodes, template)];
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
  return [...new Set(errors.length ? errors : renderedErrors(template, view, locked))];
}

const COUNT_WORDS = `one|${WORDS}|zero|twice|double|triple`;
const LOCKED_VALUE = new RegExp(`\\{\\{\\s*([\\w.-]+)[^}]*\\}\\}|[$€£¥]?\\s*\\p{N}+(?:[.,:/]\\p{N}+)*(?:\\s*%)?(?:[\\s)-]+(?:(?:business|calendar|working|per|a|each|every)\\s+)?(?:${UNITS})s?\\b)?|\\b(?:${COUNT_WORDS})s?\\b(?:[\\s-]+(?:${UNITS})s?\\b)?`, 'giu');
/** Every figure and slot in order, with the unit it counts, so "30 days" can't become "30 months" or trade places with "1.5%". */
const valuesOf = (html: string) => [...visibleText(html).matchAll(LOCKED_VALUE)].map((m) => m[0].toLowerCase().replace(/[\s)-]+/g, ' ').trim());
const blanksOf = (html: string) => [...visibleText(html).matchAll(/([\p{L}\p{N}]+)[^\p{L}\p{N}_]*_{4,}/gu)].map((m) => m[1]!.toLowerCase());

export const NUMBERS_NOTE = 'Numbers in your closing text are set in Settings → Proposals.';

/** Does a requested edit keep the figures, slots and signature blanks of the text it replaces? */
export const keepsValues = (edit: LockedEdit, current: Locked): boolean => !(edit.name in current)
  || (valuesOf(edit.html).join('|') === valuesOf(current[edit.name]!).join('|') && blanksOf(edit.html).join('|') === blanksOf(current[edit.name]!).join('|'));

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
