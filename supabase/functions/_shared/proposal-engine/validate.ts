// The contract every model-written template must meet. Errors are phrased for the model's retry.
import { blockIds as topLevelBlockIds, blankStyleContents } from './patch.ts';
import { BLOCK_REF, SLOT, lookup } from './slots.ts';
import type { Locked, LockedEdit } from './types.ts';

// Allowlist, not denylist: model output is steered by user-controlled data, so anything unlisted is refused.
const TAGS = new Set(['style', 'div', 'section', 'header', 'footer', 'main', 'article', 'p', 'span', 'b', 'strong', 'i', 'em', 'u',
  'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
  'colgroup', 'col', 'img', 'small', 'sup', 'sub', 'blockquote', 'figure', 'figcaption']);
const ATTRS = new Set(['class', 'style', 'data-block', 'colspan', 'rowspan', 'align', 'valign', 'width', 'height']);
const IMG_ATTRS = new Set(['src', 'alt']);
const UNSAFE_CSS = /@import|url\s*\(|expression\s*\(|javascript|behavior\s*:|-moz-binding/i;

function markupErrors(template: string): string[] {
  const errors: string[] = [];
  if (template.includes('<!--')) errors.push('HTML comments are not allowed.');
  for (const m of template.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    if (UNSAFE_CSS.test(m[1])) errors.push('CSS may not load anything external: no @import, url() or expressions.');
  }
  for (const [, , name, attrs] of blankStyleContents(template).matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g)) {
    const tag = name.toLowerCase();
    if (!TAGS.has(tag)) { errors.push(`The <${tag}> tag is not allowed.`); continue; }
    if ((attrs.match(/"/g) ?? []).length % 2 || (attrs.match(/'/g) ?? []).length % 2 || attrs.includes('<')) {
      errors.push(`An attribute in <${tag}> contains "<", ">" or an unbalanced quote; that is not allowed.`);
      continue;
    }
    for (const [, attr, , value] of attrs.matchAll(/([^\s=/]+)(\s*=\s*("[^"]*"|'[^']*'|[^\s"']+))?/g)) {
      const a = attr.toLowerCase();
      if (!ATTRS.has(a) && !(tag === 'img' && IMG_ATTRS.has(a))) errors.push(`The ${a} attribute is not allowed on <${tag}>.`);
      else if (value !== undefined && !/^["']/.test(value)) errors.push(`Unquoted attribute values are not allowed; quote ${a} on <${tag}>.`);
      else if (a === 'style' && UNSAFE_CSS.test(value ?? '')) errors.push('CSS may not load anything external: no @import, url() or expressions.');
    }
  }
  return errors;
}

export function unsafeErrors(html: string): string[] {
  const errors = /<script|<iframe|\son\w+\s*=|javascript:/i.test(html) ? ['Scripts, iframes and event handlers are not allowed.'] : [];
  return [...errors, ...markupErrors(html)];
}

// Words too: a model blocked from typing "50%" will happily write "fifty percent".
const NUMBER_WORDS = /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|half|quarter|twice|double|triple)\b/gi;
const numbers = (html: string): string[] => {
  const text = html.replace(SLOT, '');
  return [...(text.match(/\d+(?:[.,:]\d+)*/g) ?? []), ...(text.match(NUMBER_WORDS) ?? []).map((w) => w.toLowerCase())];
};

/** A requested change to a proposal's locked text: safe markup, real slots, and the kit's numbers left exactly as written. */
export function lockedEditErrors(edits: LockedEdit[], master: Locked, view: object): string[] {
  const errors: string[] = [];
  for (const e of edits) {
    if (!(e.name in master)) { errors.push(`There is no locked block "${e.name}" to change.`); continue; }
    if (!e.reason.trim()) errors.push(`Say why locked block "${e.name}" changed in its "reason".`);
    errors.push(...unsafeErrors(e.html).map((m) => `Locked block "${e.name}": ${m}`));
    for (const [, path] of e.html.matchAll(SLOT)) {
      if (typeof lookup(view, path) !== 'string') errors.push(`Locked block "${e.name}" uses {{${path}}}, which does not exist.`);
    }
    const added = numbers(e.html).filter((n) => !numbers(master[e.name]).includes(n));
    if (added.length) errors.push(`Locked block "${e.name}" adds or changes the number(s) ${added.join(', ')}; numbers in locked text must stay as written.`);
  }
  return errors;
}

interface ValidatableView {
  itemOrder: string[];
  items: Record<string, { name?: string }>;
}

const FILTER = /^(a|count:[a-z]+)$/;

export function validate(template: string, view: ValidatableView, locked: Locked): string[] {
  const errors = unsafeErrors(template);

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

  // Patches find blocks with the scanner, so a block it can't see could never be edited again.
  const reachable = new Set(topLevelBlockIds(template));
  const hidden = [...seen].filter((id) => !reachable.has(id));
  if (hidden.length) {
    errors.push(`Blocks ${hidden.map((id) => `"${id}"`).join(', ')} are not at the top level. Put every data-block element at the top level and close every element you open.`);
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
    .replace(/&#?\w+;/g, ' ')
    .replace(BLOCK_REF, '')
    .replace(SLOT, '');
  for (const m of visible.matchAll(/\d/g)) {
    const near = visible.slice(Math.max(0, (m.index ?? 0) - 30), (m.index ?? 0) + 20).replace(/\s+/g, ' ').trim();
    errors.push(`Typed number in text near "…${near}…"; use a slot.`);
    if (errors.length > 15) break;
  }

  return [...new Set(errors)];
}
