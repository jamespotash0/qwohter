// The words beside an amount are code's: table headings, and an amount standing alone in its cell.
// Otherwise a line's total can read as a unit price, or a price sit under "Qty".
import { type El, INLINE, LABELS, type TplNode, attr, isEl, walk } from './repeat.ts';
import { SLOT } from './slots.ts';

/** Which value each heading may stand over. */
const OVER: Record<string, string> = {
  'label.item': 'item.name', 'label.quantity': 'item.quantity', 'label.price': 'item.price', 'label.manufacturer': 'item.manufacturer', 'label.model': 'item.model', 'label.tag': 'item.tag',
  'label.description': 'row.label', 'label.amount': 'row.amount',
};
export const LABEL_SLOTS = new Set(Object.keys(LABELS).map((k) => `label.${k}`));

/** What may share the cell or paragraph of a value that has to stand alone. */
const ALONE: Record<string, string[]> = { 'item.price': ['item.price'], 'item.quantity': ['item.quantity', 'item.unit'], 'item.unit': ['item.quantity', 'item.unit'], 'terms.summary': ['terms.summary'] };

// Typed words a product row may hold: they name who makes it and which one it is, never what it costs.
const ROW_WORDS = new Set('manufacturer manufactured mfr made by part no number model catalog series sku tag mark options option item'.split(' '));

const textOf = (nodes: TplNode[]): string => nodes.map((n) => (isEl(n) ? textOf(n.children) : n)).join('');
const slotsIn = (text: string) => [...text.matchAll(SLOT)].map((m) => m[1]!);
const typed = (text: string) => text.replace(SLOT, ' ').trim();
const isCell = (el: El) => el.tag === 'td' || el.tag === 'th';
const cells = (row: El) => row.children.filter(isEl);

export function aloneErrors(text: string, around: El[]): string[] {
  const block = [...around].reverse().find((e) => !INLINE.has(e.tag));
  return slotsIn(text).filter((p) => ALONE[p]).flatMap((path) => {
    const all = textOf(block?.children ?? []);
    const used = slotsIn(all);
    const ok = !typed(all) && used.every((p) => ALONE[path]!.includes(p)) && new Set(used).size === used.length;
    if (path === 'item.unit') return ok && used.includes('item.quantity') ? [] : ['{{item.unit}} goes right beside {{item.quantity}}, in the same cell, and nowhere else.'];
    return ok ? [] : [`{{${path}}} must stand alone in its own cell or paragraph, once, with no typed text${path === 'item.quantity' ? ' ({{item.unit}} may follow it)' : ''}.`];
  });
}

export const rowWordErrors = (words: string): string[] => [...new Set((words.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !ROW_WORDS.has(w)))]
  .map((w) => `The product row may not hold the typed word "${w}"; it may only name the manufacturer, part, tag or options.`);

/** The tables of the items and pricing blocks, outside the repeated row. */
export function headingErrors(block: El): string[] {
  const errors: string[] = [];
  const kind = attr(block, 'data-block');
  walk(block.children, (n, around) => {
    const inTable = around.some((e) => e.tag === 'table') || (isEl(n) && n.tag === 'table');
    if (!inTable) return;
    const inRow = [...around, ...(isEl(n) ? [n] : [])].some((e) => attr(e, 'data-each') !== undefined);
    if (!isEl(n)) {
      if (!inRow && typed(n)) errors.push(`The ${kind} table may not have the typed heading "${typed(n).slice(0, 30)}"; use ${kind === 'items' ? '{{label.item}}, {{label.quantity}}, {{label.price}}, {{label.manufacturer}}, {{label.model}} or {{label.tag}}' : '{{label.description}} and {{label.amount}}'}.`);
      return;
    }
    if (attr(n, 'colspan') !== undefined) errors.push(`The ${kind} table may not use colspan.`);
    const condition = attr(n, 'data-if');
    if (condition === undefined || (inRow && !isCell(n))) return;
    const over = slotsIn(textOf(n.children));
    if (!(isCell(n) && condition === 'pricing.itemPrices' && over.length === 1 && /^(label|item)\.price$/.test(over[0]!))) {
      errors.push(`data-if="${condition}" on <${n.tag}> could take a heading or cell away from its column; in this table only the price column may have one, data-if="pricing.itemPrices" on both its heading and its cell.`);
    }
  });
  walk(block.children, (n) => {
    if (!isEl(n) || n.tag !== 'table') return;
    const rows = n.children.filter(isEl).flatMap((c) => (c.tag === 'tr' ? [c] : c.children.filter(isEl).filter((r) => r.tag === 'tr')));
    const repeat = rows.find((r) => attr(r, 'data-each') !== undefined);
    const headings = rows.filter((r) => r !== repeat);
    if (!repeat) { if (headings.some((r) => slotsIn(textOf(r.children)).some((p) => LABEL_SLOTS.has(p)))) errors.push('Headings belong in the same table as the data-each row.'); return; }
    if (headings.length > 1 || (headings.length && rows[0] === repeat)) errors.push(`The ${kind} table may have one heading row, above the data-each row, and nothing else.`);
    const body = cells(repeat);
    for (const head of headings.map(cells)) {
      if (head.length !== body.length) errors.push(`The ${kind} table's heading row has ${head.length} columns and its data-each row has ${body.length}.`);
      head.forEach((h, i) => {
        const [label, ...more] = slotsIn(textOf(h.children));
        const under = slotsIn(textOf(body[i]?.children ?? []));
        if (more.length || (label && !under.includes(OVER[label] ?? ''))) errors.push(`The heading {{${label}}} is not over {{${OVER[label ?? ''] ?? '…'}}}.`);
        if (body[i] && attr(h, 'data-if') !== attr(body[i]!, 'data-if')) errors.push('A heading and the cell under it need the same data-if.');
      });
    }
  });
  return errors;
}
