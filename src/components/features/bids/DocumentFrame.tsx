/** The document in a sandboxed iframe at Letter width, scaled to fit. The page's HTML is only ever srcdoc: the app reads
 *  block ids and plain text from it and never puts any of it into its own DOM as HTML. */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BLANK } from '@shared/proposal-engine/print.ts';
import { classifyBlock, type Block } from './documentState';
import type { BlockChange } from './docReview';
import { EDIT_CSS, markReview, startEditing, type TextChanges } from './frameEditing';

const LETTER_PX = 816;
// Written by the app into the frame; the frame's own CSP allows inline styles.
// The 0.6in page margin lives in @page, which only print applies; the preview gets it as padding.
const FRAME_CSS = `
body{padding:0.6in !important;box-sizing:border-box;margin:0}
[data-block]:not(style){cursor:pointer}
[data-block]:not(style):hover{outline:2px solid #d1d5db;outline-offset:2px}
[data-block][data-selected]{outline:2px solid #e8604c;outline-offset:2px}
body.readonly [data-block]{cursor:default}body.readonly [data-block]:hover{outline:none}`;

interface Props {
  html: string;
  title: string;
  selected: string | null;
  readOnly: boolean;
  onSelect: (id: string | null) => void;
  onBlocks: (blocks: Block[]) => void;
  /** Enter on a selected block: move to the edit field. */
  onEnter: () => void;
  /** Parts whose text can be typed into (double-click). */
  canEdit: (id: string) => boolean;
  /** Typed text to save; null when it couldn't be read back. */
  onEdit: (id: string, changes: TextChanges | null) => void;
  /** An AI edit's changes still waiting for Keep or Undo. Nothing can be typed until they're settled. */
  review: BlockChange[];
  onReview: (action: 'keep' | 'undo', id: string) => void;
}

export function DocumentFrame({ html, title, selected, readOnly, onSelect, onBlocks, onEnter, canEdit, onEdit, review, onReview }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(1056);
  const cleanup = useRef<(() => void) | undefined>(undefined);
  // Handlers read the latest props without re-attaching on every render.
  const live = useRef({ selected, readOnly, onSelect, onEnter, canEdit, onEdit, review, onReview, html });
  live.current = { selected, readOnly, onSelect, onEnter, canEdit, onEdit, review, onReview, html };
  const editing = useRef<ReturnType<typeof startEditing> | null>(null);

  // A hidden tab has no layout (height 0), so this is also redone whenever the pane gets a width. Same value in, same state out: no loop.
  const measure = () => {
    const h = frame.current?.contentDocument?.documentElement?.offsetHeight ?? 0;
    if (h > 0) setHeight(Math.max(h, 200));
  };

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      if (el.clientWidth <= 0) return;
      setScale(Math.min(1, el.clientWidth / LETTER_PX));
      measure();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const blocksOf = (doc: Document) => [...doc.querySelectorAll<HTMLElement>('[data-block]')].filter(e => e.tagName !== 'STYLE');

  function mark() {
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    doc.body.classList.toggle('readonly', live.current.readOnly);
    for (const e of blocksOf(doc)) e.toggleAttribute('data-selected', !live.current.readOnly && e.getAttribute('data-block') === live.current.selected);
  }

  const attach = useCallback(() => {
    cleanup.current?.();
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    const style = doc.createElement('style');
    style.textContent = FRAME_CSS + EDIT_CSS;
    editing.current = null;
    doc.head.appendChild(style);
    const els = blocksOf(doc);
    onBlocks(els.map(e => classifyBlock(e.getAttribute('data-block') ?? '', e.innerText, !!e.querySelector(BLANK))));
    const idOf = (e: HTMLElement) => e.getAttribute('data-block');
    const click = (ev: MouseEvent) => {
      const t = ev.target as Element | null;
      // A link must never take the app, or the frame, anywhere.
      if (t?.closest('a')) ev.preventDefault();
      const action = t?.closest<HTMLElement>('[data-review]');
      if (action) return live.current.onReview(action.dataset.review as 'keep' | 'undo', action.dataset.id ?? '');
      if (live.current.readOnly || editing.current) return;
      const block = t?.closest<HTMLElement>('[data-block]');
      live.current.onSelect(block && block.tagName !== 'STYLE' ? idOf(block) : null);
    };
    const dbl = (ev: MouseEvent) => {
      const block = (ev.target as Element | null)?.closest<HTMLElement>('[data-block]');
      const id = block?.getAttribute('data-block');
      const l = live.current;
      if (!block || !id || block.tagName === 'STYLE' || l.readOnly || l.review.length || editing.current || !l.canEdit(id)) return;
      editing.current = startEditing(doc, block, { x: ev.clientX, y: ev.clientY }, changes => {
        editing.current = null;
        // Text that can't be read back: show the saved page again.
        if (changes === null && frame.current) frame.current.srcdoc = live.current.html;
        if (changes === null || changes.length) live.current.onEdit(id, changes);
      });
    };
    const key = (ev: KeyboardEvent) => {
      if (editing.current) {
        if (ev.key === 'Enter') { ev.preventDefault(); editing.current.commit(); }
        else if (ev.key === 'Escape') editing.current.cancel();
        return;
      }
      if (ev.key === 'Escape') return live.current.onSelect(null);
      if (live.current.readOnly) return;
      if (ev.key === 'Enter' && live.current.selected) { ev.preventDefault(); return live.current.onEnter(); }
      if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
      ev.preventDefault();
      const ids = blocksOf(doc).map(idOf);
      const at = ids.indexOf(live.current.selected ?? null);
      const next = ev.key === 'ArrowDown' ? Math.min(ids.length - 1, at + 1) : Math.max(0, at < 0 ? 0 : at - 1);
      live.current.onSelect(ids[next] ?? null);
    };
    doc.addEventListener('click', click);
    doc.addEventListener('keydown', key);
    doc.addEventListener('dblclick', dbl);
    cleanup.current = () => { doc.removeEventListener('click', click); doc.removeEventListener('keydown', key); doc.removeEventListener('dblclick', dbl); };
    markReview(doc, live.current.review);
    measure();
    mark();
  }, [onBlocks]);

  useEffect(() => () => cleanup.current?.(), []);

  // The frame's own document is the only thing touched.
  useEffect(mark, [selected, readOnly, html]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!doc?.body) return;
    markReview(doc, review);
    measure();
  }, [review]);

  return (
    <div ref={box} className="w-full" style={{ height: height * scale }}>
      <iframe
        ref={frame}
        title={title}
        sandbox="allow-same-origin"
        srcDoc={html}
        onLoad={attach}
        tabIndex={0}
        className="block border border-[var(--line)] bg-white"
        style={{ width: LETTER_PX, height, transform: `scale(${scale})`, transformOrigin: 'top left', maxWidth: 'none' }}
      />
    </div>
  );
}
