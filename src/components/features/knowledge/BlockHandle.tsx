/** The handle beside a block: drag to move it, or click for a menu that works from the keyboard too. */

import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Editor } from '@tiptap/react';
import { NodeSelection } from '@tiptap/pm/state';
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { blockUnder, ITEMS, moveBlock, moveBlockTo } from './blocks';

export function BlockHandle({ editor, area }: { editor: Editor; area: RefObject<HTMLDivElement | null> }) {
  const [at, setAt] = useState<{ pos: number; top: number } | null>(null);
  const [open, setOpen] = useState(false);
  const menuOpen = useRef(false);
  const dragged = useRef<number | null>(null);
  menuOpen.current = open;

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const place = (pos: number | null) => {
      const dom = pos === null ? null : editor.view.nodeDOM(pos);
      if (pos === null || !(dom instanceof HTMLElement)) return;
      setAt({ pos, top: dom.getBoundingClientRect().top - el.getBoundingClientRect().top });
    };
    const move = (e: MouseEvent) => {
      if (menuOpen.current) return;
      const box = editor.view.dom.getBoundingClientRect();
      // From inside the text, so the handle stays while the pointer travels to it.
      const hit = editor.view.posAtCoords({ left: Math.min(Math.max(e.clientX, box.left + 32), box.right - 8), top: e.clientY });
      if (hit) place(blockUnder(editor, hit));
    };
    const leave = () => { if (!menuOpen.current) setAt(null); };
    // Ours, so a list item keeps its box and nothing can be lost on the way.
    const drop = (e: DragEvent) => {
      const from = dragged.current;
      if (from === null) return;
      e.preventDefault();
      e.stopPropagation();
      dragged.current = null;
      const box = editor.view.dom.getBoundingClientRect();
      const hit = editor.view.posAtCoords({ left: Math.min(Math.max(e.clientX, box.left + 32), box.right - 8), top: e.clientY });
      const to = hit && blockUnder(editor, hit);
      const dom = to === null ? null : editor.view.nodeDOM(to);
      if (to === null || !(dom instanceof HTMLElement)) return;
      const r = dom.getBoundingClientRect();
      moveBlockTo(editor, from, to, e.clientY > r.top + r.height / 2);
    };
    el.addEventListener('drop', drop, true);
    el.addEventListener('mousemove', move);
    el.addEventListener('mouseleave', leave);
    editor.on('update', leave);
    return () => { el.removeEventListener('drop', drop, true); el.removeEventListener('mousemove', move); el.removeEventListener('mouseleave', leave); editor.off('update', leave); };
  }, [editor, area]);

  if (!at) return null;
  const node = editor.state.doc.nodeAt(at.pos);
  if (!node) return null;

  const addBelow = () => {
    const end = at.pos + node.nodeSize;
    const inList = ITEMS.has(node.type.name);
    editor.chain().insertContentAt(end, inList ? { type: node.type.name, content: [{ type: 'paragraph' }] } : { type: 'paragraph' }).setTextSelection(end + (inList ? 2 : 1)).focus().insertContent(inList ? '' : '/').run();
  };
  const drag = (e: React.DragEvent) => {
    const { view } = editor;
    const dom = view.nodeDOM(at.pos) as HTMLElement;
    // Shows what's moving. The drop itself is handled above.
    if (NodeSelection.isSelectable(node)) view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at.pos)));
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', node.textContent);
    e.dataTransfer.setDragImage(dom, 0, 0);
    dragged.current = at.pos;
  };
  const button = 'flex h-6 items-center justify-center rounded text-[var(--content-muted-text)] hover:bg-[var(--sidebar-nav-bg-hover)]';
  return (
    <div className="absolute -left-14 hidden w-12 justify-end md:flex" style={{ top: at.top }} contentEditable={false}>
      <button type="button" aria-label="Add a block below" title="Add a block below" onClick={addBelow} className={`${button} w-6`}><Plus className="h-4 w-4" /></button>
      {/* Not the menu's trigger: that opens on press, which cancels the drag and can drop it on Delete. */}
      <button type="button" draggable aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(true)} onDragStart={drag} onDragEnd={() => { dragged.current = null; }}
        aria-label="Move or delete this block" title="Drag to move, click for more" className={`${button} w-5 cursor-grab active:cursor-grabbing`}><GripVertical className="h-4 w-4" /></button>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild><span aria-hidden tabIndex={-1} className="pointer-events-none absolute bottom-0 right-0 h-0 w-5" /></DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => moveBlock(editor, at.pos, -1)}><ArrowUp className="mr-2 h-4 w-4" />Move up</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => moveBlock(editor, at.pos, 1)}><ArrowDown className="mr-2 h-4 w-4" />Move down</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => editor.chain().focus().deleteRange({ from: at.pos, to: at.pos + node.nodeSize }).run()}><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
