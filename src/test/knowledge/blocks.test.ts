import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import type { Editor as ReactEditor } from '@tiptap/react';
import { articleKit } from '@/components/features/knowledge/articleKit';
import { blockAt, blockUnder, moveBlock, moveBlockTo } from '@/components/features/knowledge/blocks';
import { findItems } from '@/components/features/knowledge/SlashMenu';

let e: ReactEditor;
const open = (content: string) => { e = new Editor({ extensions: articleKit(false), content }) as ReactEditor; return e; };
const posOf = (text: string) => { let at = -1; e.state.doc.descendants((n, p) => { if (n.isText && n.text === text) at = p; }); return at; };
afterEach(() => e?.destroy());

describe('moving blocks', () => {
  it('swaps a block with its neighbour', () => {
    open('<p>one</p><h2>two</h2><p>three</p>');
    expect(moveBlock(e, blockAt(e, posOf('two'))!, -1)).toBe(true);
    expect(e.getHTML()).toMatch(/two<\/h2><p>one<\/p><p>three/);
    expect(moveBlock(e, blockAt(e, posOf('one'))!, 1)).toBe(true);
    expect(e.getText().split(/\s+/).filter(Boolean)).toEqual(['two', 'three', 'one']);
  });
  it('moves one list item, not the whole list, and stops at the ends', () => {
    open('<ul><li><p>a</p></li><li><p>b</p></li></ul>');
    expect(moveBlock(e, blockAt(e, posOf('b'))!, -1)).toBe(true);
    expect(e.getText().split(/\s+/).filter(Boolean)).toEqual(['b', 'a']);
    expect(moveBlock(e, blockAt(e, posOf('b'))!, -1)).toBe(false);
  });
});

describe('dragging blocks', () => {
  const words = () => e.getText().split(/\s+/).filter(Boolean);
  const drag = (what: string, to: string, after: boolean) => moveBlockTo(e, blockAt(e, posOf(what))!, blockAt(e, posOf(to))!, after);
  const list = (...t: string[]) => `<ul data-type="taskList">${t.map((x) => `<li data-type="taskItem" data-checked="false"><p>${x}</p></li>`).join('')}</ul>`;

  it('moves within a list', () => {
    open(list('a', 'b', 'c') + '<p>end</p>');
    drag('a', 'c', true);
    expect(words()).toEqual(['b', 'c', 'a', 'end']);
    drag('a', 'b', false);
    expect(words()).toEqual(['a', 'b', 'c', 'end']);
    expect(e.state.doc.childCount).toBe(2);
  });
  it('takes an item out of its list without losing it or its box', () => {
    open(`<p>top</p>${list('a', 'b')}`);
    drag('b', 'top', false);
    expect(words()).toEqual(['b', 'top', 'a']);
    expect(e.state.doc.firstChild!.type.name).toBe('taskList');
  });
  it('removes a list that has become empty', () => {
    open(`${list('a')}<p>end</p>`);
    drag('a', 'end', true);
    expect(words()).toEqual(['end', 'a']);
    expect(e.state.doc.child(0).type.name).toBe('paragraph');
  });
  it('puts a paragraph beside a list, never inside an item', () => {
    open(`<p>top</p>${list('a', 'b')}`);
    drag('top', 'b', true);
    expect(words()).toEqual(['a', 'b', 'top']);
    expect(e.state.doc.lastChild!.type.name).toBe('paragraph');
  });
  it('does nothing when dropped on itself', () => {
    open('<p>one</p><ul><li><p>two</p><ul><li><p>three</p></li></ul></li></ul>');
    const was = e.getHTML();
    expect(drag('one', 'one', true)).toBe(false);
    expect(drag('two', 'three', true)).toBe(false);
    expect(e.getHTML()).toBe(was);
  });
  it('never loses a word, whatever is dropped where', () => {
    const doc = `<h2>h</h2><p>p</p>${list('a', 'b')}<ol><li><p>x</p></li><li><p>y</p></li></ol><blockquote><p>q</p></blockquote><table><tbody><tr><td><p>t</p></td></tr></tbody></table><p>z</p>`;
    const all = ['h', 'p', 'a', 'b', 'x', 'y', 'q', 't', 'z'];
    for (const from of all) for (const to of all) for (const after of [true, false]) {
      open(doc); drag(from, to, after);
      expect([...words()].sort(), `${from} ${after ? 'after' : 'before'} ${to}`).toEqual([...all].sort());
      expect(() => e.state.doc.check()).not.toThrow();
      e.destroy();
    }
  });
});

it('points at a divider, not the block below it', () => {
  open('<p>one</p><hr><p>two</p>');
  let hr = -1; e.state.doc.descendants((n, p) => { if (n.type.name === 'horizontalRule') hr = p; });
  expect(blockUnder(e, { pos: hr + 1, inside: hr })).toBe(hr);
  expect(blockUnder(e, { pos: 2, inside: 0 })).toBe(0);
});

it('finds blocks by name or by another word for them', () => {
  const names = (q: string) => findItems({ attach: vi.fn(), write: vi.fn() }, q).map((i) => i.title);
  expect(names('todo')).toEqual(['Checklist']);
  expect(names('head')).toEqual(['Heading', 'Small heading']);
  expect(names('zzz')).toEqual([]);
  expect(findItems({ attach: vi.fn() }, 'write')).toEqual([]);
});
