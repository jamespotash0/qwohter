/** Type / in an article to add a block. */

import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import { ReactRenderer } from '@tiptap/react';
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';
import { Code, Heading2, Heading3, List, ListChecks, ListOrdered, Minus, Paperclip, Sparkles, Table, TextQuote, Type } from 'lucide-react';
import tippy, { type Instance } from 'tippy.js';
import { cn } from '@/lib/utils';

/** No `write` where the AI may not write. */
export interface SlashActions { attach: () => void; write?: () => void }
interface Item { title: string; words: string; icon: typeof Type; run: (e: Editor) => void }

const block = (title: string, words: string, icon: typeof Type, run: Item['run']): Item => ({ title, words, icon, run });
const items = (actions: SlashActions): Item[] => [
  ...(actions.write ? [{ title: 'Write with AI', words: 'ai assistant draft', icon: Sparkles, run: actions.write }] : []),
  block('Text', 'paragraph plain', Type, (e) => e.chain().focus().setParagraph().run()),
  block('Heading', 'title h1 h2', Heading2, (e) => e.chain().focus().setHeading({ level: 2 }).run()),
  block('Small heading', 'subheading h3', Heading3, (e) => e.chain().focus().setHeading({ level: 3 }).run()),
  block('Bulleted list', 'bullets points', List, (e) => e.chain().focus().toggleBulletList().run()),
  block('Numbered list', 'steps ordered', ListOrdered, (e) => e.chain().focus().toggleOrderedList().run()),
  block('Checklist', 'todo to-do task', ListChecks, (e) => e.chain().focus().toggleTaskList().run()),
  block('Table', 'grid rows columns', Table, (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()),
  block('Quote', 'callout note', TextQuote, (e) => e.chain().focus().toggleBlockquote().run()),
  block('Divider', 'line rule', Minus, (e) => e.chain().focus().setHorizontalRule().run()),
  block('Code', 'monospace', Code, (e) => e.chain().focus().toggleCodeBlock().run()),
  { title: 'File', words: 'attach upload pdf image', icon: Paperclip, run: actions.attach },
];
export const findItems = (actions: SlashActions, query: string) => {
  const q = query.toLowerCase();
  return items(actions).filter((i) => i.title.toLowerCase().includes(q) || i.words.split(' ').some((w) => w.startsWith(q)));
};

interface ListRef { key: (e: KeyboardEvent) => boolean }
const Menu = forwardRef<ListRef, SuggestionProps<Item>>(({ items: found, command }, ref) => {
  const [at, setAt] = useState(0);
  useEffect(() => setAt(0), [found]);
  useEffect(() => document.getElementById(`slash-${at}`)?.scrollIntoView?.({ block: 'nearest' }), [at]);
  useImperativeHandle(ref, () => ({
    key: (e) => {
      if (!found.length) return false;
      if (e.key === 'ArrowDown') { setAt((at + 1) % found.length); return true; }
      if (e.key === 'ArrowUp') { setAt((at + found.length - 1) % found.length); return true; }
      if (e.key === 'Enter' || e.key === 'Tab') { command(found[at]!); return true; }
      return false;
    },
  }));
  // Nothing matches: the person is just typing a slash.
  if (!found.length) return null;
  return (
    <div role="listbox" aria-label="Add a block" className="max-h-80 w-56 overflow-y-auto rounded-[var(--radius-menu)] border border-[var(--line)] bg-popover p-1 text-sm text-popover-foreground shadow-[var(--menu-shadow)]">
      {found.map((i, n) => (
        <button key={i.title} id={`slash-${n}`} type="button" role="option" aria-selected={n === at} onMouseEnter={() => setAt(n)} onMouseDown={(e) => { e.preventDefault(); command(i); }}
          className={cn('flex w-full items-center gap-3 rounded px-2 py-1.5 text-left', n === at && 'bg-[var(--sidebar-nav-bg-hover)]')}>
          <i.icon className="h-4 w-4 text-[var(--content-muted-text)]" aria-hidden />{i.title}
        </button>
      ))}
    </div>
  );
});
Menu.displayName = 'SlashMenu';

/** `actions` is read when used, so the page can change what they do. */
export const slashMenu = (actions: () => SlashActions) => Extension.create({
  name: 'articleSlash',
  addProseMirrorPlugins() {
    return [Suggestion<Item>({
      editor: this.editor,
      pluginKey: new PluginKey('articleSlash'),
      char: '/',
      allow: ({ state, range }) => state.doc.resolve(range.from).parent.type.name !== 'codeBlock',
      items: ({ query }) => findItems(actions(), query),
      command: ({ editor, range, props }: { editor: Editor; range: Range; props: Item }) => { editor.chain().focus().deleteRange(range).run(); props.run(editor); },
      render: () => {
        let view: ReactRenderer<ListRef> | undefined;
        let popup: Instance | undefined;
        const at = (p: SuggestionProps<Item>) => () => p.clientRect?.() ?? new DOMRect();
        return {
          onStart: (p) => {
            view = new ReactRenderer(Menu, { props: p, editor: p.editor });
            popup = tippy(document.body, { getReferenceClientRect: at(p), appendTo: () => document.body, content: view.element, showOnCreate: true, interactive: true, trigger: 'manual', placement: 'bottom-start', arrow: false, maxWidth: 'none' });
          },
          onUpdate: (p) => { view?.updateProps(p); popup?.setProps({ getReferenceClientRect: at(p) }); },
          onKeyDown: ({ event }: SuggestionKeyDownProps) => {
            if (event.key === 'Escape') { popup?.hide(); return true; }
            return popup?.state.isVisible ? view?.ref?.key(event) ?? false : false;
          },
          onExit: () => { popup?.destroy(); view?.destroy(); },
        };
      },
    })];
  },
});
