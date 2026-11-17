// The contract every model-written template must meet. Errors are phrased for the model's retry.
import { BLOCK_REF, SLOT, lookup } from './slots.ts';
import type { Locked } from './types.ts';

interface ValidatableView {
  itemOrder: string[];
  items: Record<string, { name?: string }>;
}

const FILTER = /^(a|count:[a-z]+)$/;

export function validate(template: string, view: ValidatableView, locked: Locked): string[] {
  const errors: string[] = [];

  if (/<script|<iframe|\son\w+\s*=|javascript:/i.test(template)) {
    errors.push('Scripts, iframes and event handlers are not allowed.');
  }

  const blockRefs = [...template.matchAll(BLOCK_REF)].map((m) => m[1]);
  for (const name of new Set(blockRefs)) {
    if (!(name in locked)) errors.push(`Unknown locked block {{block:${name}}}.`);
  }
  for (const name of Object.keys(locked)) {
    const n = blockRefs.filter((b) => b === name).length;
    if (n !== 1) errors.push(`Locked block {{block:${name}}} must appear exactly once (found ${n}).`);
  }

  for (const [, path, filter] of template.replace(BLOCK_REF, '').matchAll(SLOT)) {
    const value = lookup(view, path);
    if (value === undefined) errors.push(`Slot {{${path}}} does not exist.`);
    else if (typeof value !== 'string') errors.push(`Slot {{${path}}} is not a single value; use one of its fields.`);
    if (filter !== undefined && !FILTER.test(filter)) errors.push(`Slot {{${path}|${filter}}} uses an unknown filter; use |a or |count:<unit>.`);
  }

  const blockIds = [...template.matchAll(/data-block="([^"]*)"/g)].map((m) => m[1]);
  if (!blockIds.length) errors.push('The template has no data-block elements; every top-level element needs one.');
  const seen = new Set<string>();
  for (const id of blockIds) {
    if (!/^[\w-]+$/.test(id)) errors.push(`Block id "${id}" may only use letters, digits, "_" and "-".`);
    if (seen.has(id)) errors.push(`duplicate block id "${id}".`);
    seen.add(id);
  }

  for (const id of view.itemOrder) {
    const label = view.items[id]?.name || id;
    if (!template.includes(`items.${id}.`)) errors.push(`${label} (items.${id}) is missing from the document.`);
    if (blockIds.length && !seen.has(`item-${id}`)) errors.push(`The block "item-${id}" is missing; ${label} needs its own section.`);
  }

  // Every number must come from a slot, so no digit may appear in visible text.
  const visible = template
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(BLOCK_REF, '')
    .replace(SLOT, '');
  for (const m of visible.matchAll(/\d/g)) {
    const near = visible.slice(Math.max(0, (m.index ?? 0) - 30), (m.index ?? 0) + 20).replace(/\s+/g, ' ').trim();
    errors.push(`Typed number in text near "…${near}…"; use a slot.`);
    if (errors.length > 15) break;
  }

  return [...new Set(errors)];
}
