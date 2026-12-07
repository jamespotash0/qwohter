/** Finding and moving an article's blocks. A move always inserts before it removes, so a block can't be lost. */

import type { Editor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';

export const ITEMS = new Set(['listItem', 'taskItem']);

/** Where the block around `pos` starts: the list item it's in, else the top-level block. */
export function blockAt(editor: Editor, pos: number): number | null {
  const $pos = editor.state.doc.resolve(Math.min(pos, editor.state.doc.content.size));
  for (let d = $pos.depth; d > 0; d--) if (ITEMS.has($pos.node(d).type.name)) return $pos.before(d);
  return $pos.depth ? $pos.before(1) : $pos.nodeAfter ? pos : null;
}

/** The block under the pointer. A divider has no inside, so it's the node itself. */
export function blockUnder(editor: Editor, hit: { pos: number; inside: number }): number | null {
  if (hit.inside < 0) return blockAt(editor, hit.pos);
  const node = editor.state.doc.nodeAt(hit.inside);
  return node?.isBlock && node.isLeaf ? hit.inside : blockAt(editor, hit.inside + 1);
}

/** Swaps the block with its neighbour above (-1) or below (1). */
export function moveBlock(editor: Editor, pos: number, by: -1 | 1): boolean {
  const { state } = editor;
  const $pos = state.doc.resolve(pos);
  const node = $pos.nodeAfter;
  const other = by < 0 ? $pos.nodeBefore : node && state.doc.resolve(pos + node.nodeSize).nodeAfter;
  if (!node || !other) return false;
  const to = by < 0 ? pos - other.nodeSize : pos + other.nodeSize;
  const tr = state.tr.delete(pos, pos + node.nodeSize).insert(to, node);
  editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(to + 1))).scrollIntoView());
  return true;
}

/** Moves the block at `from` before or after the one at `to`. A list item dropped outside a list of its kind gets its own list. */
export function moveBlockTo(editor: Editor, from: number, to: number, after: boolean): boolean {
  const { state } = editor;
  const node = state.doc.nodeAt(from);
  if (!node || !state.doc.nodeAt(to) || (to >= from && to < from + node.nodeSize)) return false;
  const home = state.doc.resolve(from).parent;
  let $to = state.doc.resolve(to);
  let content = node;
  if (!$to.parent.canReplaceWith($to.index(), $to.index(), node.type) || (ITEMS.has($to.parent.child($to.index()).type.name) && !ITEMS.has(node.type.name))) {
    // Beside the whole list, quote or table that the target is in.
    $to = state.doc.resolve($to.depth ? $to.before(1) : to);
    if (ITEMS.has(node.type.name)) content = home.type.create(home.attrs, node);
    if ($to.pos <= from && from < $to.pos + $to.nodeAfter!.nodeSize && !ITEMS.has(node.type.name)) return false;
  }
  const at = after ? $to.pos + $to.nodeAfter!.nodeSize : $to.pos;
  if (at === from || (at === from + node.nodeSize && content === node)) return false;
  const tr = state.tr.insert(at, content);
  // The last item takes its list with it: an empty list isn't allowed.
  let [start, end] = [from, from + node.nodeSize];
  for (let $s = state.doc.resolve(start); $s.depth && $s.parent.childCount === 1; $s = state.doc.resolve(start)) { start = $s.before(); end = start + state.doc.nodeAt(start)!.nodeSize; }
  // Unless the block has just been put inside it.
  if (at > start && at < end) [start, end] = [from, from + node.nodeSize];
  tr.delete(tr.mapping.map(start, 1), tr.mapping.map(end, -1));
  const landed = tr.mapping.slice(1).map(at, 1);
  editor.view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(landed + 1, tr.doc.content.size)))));
  return true;
}
