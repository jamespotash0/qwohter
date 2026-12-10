// What an AI edit changed, part by part and word by word; pure, so it's tested without a browser.

export interface BlockText { id: string; text: string }
export type BlockChange =
  | { id: string; kind: 'changed'; words: WordPart[] }
  | { id: string; kind: 'added'; text: string }
  /** after: the part it sat after, still in the document (null: the top). */
  | { id: string; kind: 'removed'; text: string; after: string | null };
export interface WordPart { text: string; op: '=' | '+' | '-' }

/** The review of one AI edit: the render before it and the render it's on now. Undo moves renderId along. */
export interface Review { baseRenderId: string; baseBlocks: BlockText[]; renderId: string; kept: string[] }

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

export function diffBlocks(before: BlockText[], after: BlockText[]): BlockChange[] {
  const now = new Map(after.map(b => [b.id, b.text]));
  const was = new Map(before.map(b => [b.id, b.text]));
  const out: BlockChange[] = [];
  for (const b of after) {
    const old = was.get(b.id);
    if (old === undefined) out.push({ id: b.id, kind: 'added', text: norm(b.text) });
    else if (norm(old) !== norm(b.text)) out.push({ id: b.id, kind: 'changed', words: diffWords(norm(old), norm(b.text)) });
  }
  before.forEach((b, i) => {
    if (now.has(b.id)) return;
    const after = before.slice(0, i).reverse().find(p => now.has(p.id))?.id ?? null;
    out.push({ id: b.id, kind: 'removed', text: norm(b.text), after });
  });
  return out;
}

/** Word-level LCS. Parts are a few hundred words at most, so the table stays small. */
export function diffWords(a: string, b: string): WordPart[] {
  const x = a.split(/(\s+)/).filter(Boolean);
  const y = b.split(/(\s+)/).filter(Boolean);
  // ponytail: O(n·m) table; fine for a paragraph, swap for Myers if whole pages get diffed.
  const t = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) t[i]![j] = x[i] === y[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
  const out: WordPart[] = [];
  const push = (text: string, op: WordPart['op']) => {
    const last = out[out.length - 1];
    if (last?.op === op) last.text += text; else out.push({ text, op });
  };
  let i = 0, j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) { push(x[i]!, '='); i++; j++; }
    else if (t[i + 1]![j]! >= t[i]![j + 1]!) push(x[i++]!, '-');
    else push(y[j++]!, '+');
  }
  while (i < x.length) push(x[i++]!, '-');
  while (j < y.length) push(y[j++]!, '+');
  return out;
}

/** The changes still waiting for Keep or Undo. */
export const pending = (r: Review, now: BlockText[]) => diffBlocks(r.baseBlocks, now).filter(c => !r.kept.includes(c.id));

/** Block ids and their text from a rendered page, read without running anything in it. */
export function blockTexts(html: string): BlockText[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll<HTMLElement>('[data-block]')].filter(e => e.tagName !== 'STYLE')
    .map(e => ({ id: e.getAttribute('data-block') ?? '', text: e.textContent ?? '' }));
}
