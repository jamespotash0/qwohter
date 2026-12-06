// Block-level edits to a template, and the rule for when a change needs the model at all.
import type { Patch, ProposalView } from './types.ts';

interface Block { id: string; start: number; end: number }

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const TAG = /<(\/?)([a-zA-Z][\w-]*)\b([^>]*?)(\/?)>/g;

/** CSS can contain "<" or ">"; blank it out (same length, so indexes still match) before scanning tags. */
export const blankStyleContents = (template: string): string =>
  template.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, open: string, css: string, close: string) => open + ' '.repeat(css.length) + close);

/** Top-level elements that carry data-block. validate() rejects any data-block this scanner can't reach. */
function blocks(template: string): Block[] {
  const out: Block[] = [];
  let depth = 0;
  let open: { id: string; start: number } | null = null;
  for (const m of blankStyleContents(template).matchAll(TAG)) {
    const [whole, closing, name, attrs, selfClose] = m;
    const at = m.index ?? 0;
    if (closing) {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && open) { out.push({ ...open, end: at + whole.length }); open = null; }
      continue;
    }
    const isVoid = VOID.has(name.toLowerCase()) || selfClose === '/';
    if (depth === 0) {
      const id = /data-block="([^"]*)"/.exec(attrs)?.[1];
      if (id !== undefined) {
        if (isVoid) { out.push({ id, start: at, end: at + whole.length }); continue; }
        open = { id, start: at };
      }
    }
    if (!isVoid) depth++;
  }
  return out;
}

export const blockIds = (template: string): string[] => blocks(template).map((b) => b.id);

/** The html must be exactly one top-level block; returns its id. */
function singleBlockId(html: string): string | null {
  const found = blocks(html.trim());
  return found.length === 1 && found[0].start === 0 && found[0].end === html.trim().length ? found[0].id : null;
}

export function applyPatch(template: string, patch: Patch): { template: string } | { error: string } {
  let t = template;
  const find = (id: string) => blocks(t).find((b) => b.id === id);

  for (const id of patch.remove) {
    const b = find(id);
    if (!b) return { error: `Cannot remove unknown block "${id}".` };
    t = t.slice(0, b.start) + t.slice(b.end).replace(/^\n/, '');
  }
  for (const { id, html } of patch.replace) {
    const b = find(id);
    if (!b) return { error: `Cannot replace unknown block "${id}".` };
    if (singleBlockId(html) !== id) return { error: `The replacement for "${id}" must be one element with data-block="${id}".` };
    t = t.slice(0, b.start) + html.trim() + t.slice(b.end);
  }
  for (const { after, html } of patch.insert) {
    const id = singleBlockId(html);
    if (!id) return { error: 'Each inserted html must be one element with its own data-block.' };
    if (find(id)) return { error: `Cannot insert block "${id}": duplicate of an existing block.` };
    if (after === null) {
      const first = blocks(t)[0];
      const at = first ? first.start : t.length;
      t = `${t.slice(0, at)}${html.trim()}\n${t.slice(at)}`;
      continue;
    }
    const b = find(after);
    if (!b) return { error: `Cannot insert after unknown block "${after}".` };
    t = `${t.slice(0, b.end)}\n${html.trim()}${t.slice(b.end)}`;
  }
  return { template: t };
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
const stcDiffers = (v: ProposalView) => new Set(v.itemOrder.map((id) => v.items[id]?.stc)).size > 1;

/** Structure changes need the model; value changes only refill slots. */
export function needsModel(prev: ProposalView | null, next: ProposalView): boolean {
  if (!prev) return true;
  return !sameSet(prev.itemOrder, next.itemOrder)
    || !sameSet(prev.leadTimeOrder, next.leadTimeOrder)
    || !sameSet(Object.keys(prev.misc), Object.keys(next.misc))
    || !sameSet(prev.pricing.sectionOrder, next.pricing.sectionOrder)
    || !prev.pricing.tax !== !next.pricing.tax
    || stcDiffers(prev) !== stcDiffers(next);
}
