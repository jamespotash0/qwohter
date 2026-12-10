// The dealer's own changes to a document: typed text, and undoing parts of an AI edit. No model.
import { applyPatch, blocks } from './patch.ts';
import { BLOCK_REF, SLOT } from './slots.ts';
import type { Patch } from './types.ts';

export interface TextChange { before: string; after: string }

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', times: '×', deg: '°',
};
/** Template text as the browser shows it; an unknown entity stays as written, so that piece just won't match. */
export const decode = (s: string) =>
  s.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : NAMED[e.toLowerCase()] ?? m);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

interface Piece { start: number; end: number; text: string; beforeArticleSlot: boolean }

/** Text between tags and slots: each is one text node in the page (slot values print in their own span). */
function pieces(html: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const part of html.split(/(<[^>]*>)/)) {
    if (!part.startsWith('<')) {
      let from = 0;
      for (const m of part.matchAll(new RegExp(SLOT.source, 'g'))) {
        const i = m.index ?? 0;
        out.push({ start: at + from, end: at + i, text: decode(part.slice(from, i)), beforeArticleSlot: m[2] === 'a' });
        from = i + m[0].length;
      }
      out.push({ start: at + from, end: at + part.length, text: decode(part.slice(from)), beforeArticleSlot: false });
    }
    at += part.length;
  }
  return out.filter((p) => p.text.length > 0 || p.beforeArticleSlot);
}

/** Replaces the changed text in one block, in order. Amounts and closing text aren't text here. */
export function applyTextEdit(template: string, blockId: string, changes: TextChange[]): { template: string } | { error: string } {
  const block = blocks(template).find((b) => b.id === blockId);
  if (!block) return { error: 'That part is no longer in the document. Reload and try again.' };
  const html = template.slice(block.start, block.end);
  if (/<(style|script)\b/i.test(html)) return { error: "That part can't be edited here. Ask in the chat." };
  if (new RegExp(BLOCK_REF.source).test(html)) return { error: 'Closing text is changed from the chat or Proposal Style.' };
  if (/\bdata-each=/.test(html)) return { error: 'Rows come from the price. Ask in the chat to change them.' };
  const found = pieces(html);
  let cursor = 0;
  const edits: { start: number; end: number; text: string }[] = [];
  for (const { before, after } of changes) {
    const clean = after.replace(/ /g, ' ').replace(/[\r\n]+/g, ' ');
    let hit = -1;
    let text = clean;
    for (let i = cursor; i < found.length && hit < 0; i++) {
      const p = found[i]!;
      if (p.text === before) hit = i;
      // "a"/"an" before a figure prints in the same text node as the words before it.
      const article = p.beforeArticleSlot ? /^(.*?)(an? )$/.exec(before) : null;
      if (hit < 0 && article && article[1] === p.text) {
        if (!clean.endsWith(article[2]!)) return { error: 'Keep the "a" or "an" before an amount. Ask in the chat to change it.' };
        hit = i;
        text = clean.slice(0, -article[2]!.length);
      }
    }
    if (hit < 0) return { error: "That edit couldn't be matched to the document. Reload and try again, or ask in the chat." };
    edits.push({ start: found[hit]!.start, end: found[hit]!.end, text: esc(text) });
    cursor = hit + 1;
  }
  let out = html;
  for (const e of edits.reverse()) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return { template: template.slice(0, block.start) + out + template.slice(block.end) };
}

/** Puts the named parts back as `base` had them: changed ones restored, added ones removed, removed ones re-inserted. */
export function revertBlocks(current: string, base: string, ids: string[]): { template: string } | { error: string } {
  const cur = blocks(current);
  const old = blocks(base);
  const html = (t: string, b: { start: number; end: number }) => t.slice(b.start, b.end);
  const patch: Patch = { replace: [], insert: [], remove: [] };
  const present = new Set(cur.map((b) => b.id));
  for (const id of ids) {
    const was = old.find((b) => b.id === id);
    const now = cur.find((b) => b.id === id);
    if (was && now) patch.replace.push({ id, html: html(base, was) });
    else if (now) patch.remove.push(id);
  }
  // Re-inserted in the base's order, each after the nearest earlier part that will be there.
  for (const [i, was] of old.entries()) {
    if (!ids.includes(was.id) || present.has(was.id)) continue;
    const after = old.slice(0, i).reverse().find((b) => present.has(b.id) && !patch.remove.includes(b.id))?.id ?? null;
    patch.insert.push({ after, html: html(base, was) });
    present.add(was.id);
  }
  return applyPatch(current, patch);
}
