// Slot grammar: {{path}}, {{path|a}}, {{path|count:unit}}, {{block:name}}.
import { article, countUnit } from './format.ts';
import type { Locked } from './types.ts';

export const SLOT = /\{\{\s*([\w.-]+)(?:\|([\w:]+))?\s*\}\}/g;
export const BLOCK_REF = /\{\{\s*block:([\w-]+)\s*\}\}/g;

export function lookup(view: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>(
    (node, key) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined),
    view,
  );
}

const esc = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Value plus whatever the filter adds; `prefix` sits outside the highlight (the article). */
function applyFilter(value: string, filter?: string): { prefix: string; text: string } {
  if (filter === 'a') return { prefix: `${article(value)} `, text: value };
  if (filter?.startsWith('count:')) return { prefix: '', text: countUnit(value, filter.slice(6)) };
  return { prefix: '', text: value };
}

/** One slot's output: plain inside a tag, with a highlight span in text. */
export function fillSlot(view: unknown, path: string, filter: string | undefined, inTag: boolean): string {
  const { prefix, text } = applyFilter(String(lookup(view, path) ?? ''), filter);
  return inTag ? esc(prefix + text) : `${prefix}<span class="f">${esc(text).replace(/\n/g, '<br>')}</span>`;
}

/** Insert locked blocks, then fill slots. */
export function render(template: string, view: unknown, locked: Locked): string {
  const withBlocks = template.replace(BLOCK_REF, (_, name: string) => locked[name] ?? '');
  return withBlocks
    .split(/(<[^>]*>)/)
    .map((part) => {
      const filled = part.replace(SLOT, (_, path: string, filter?: string) => fillSlot(view, path, filter, part.startsWith('<')));
      // No logo: no <img>, rather than a broken one.
      return /^<img\b[^>]*\bsrc\s*=\s*(""|'')/i.test(filled) ? '' : filled;
    })
    .join('');
}
