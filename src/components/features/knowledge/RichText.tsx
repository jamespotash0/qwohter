/** An article's text, edited in place: / for blocks, a toolbar on selected text, and a handle to move blocks. */

import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import Placeholder from '@tiptap/extension-placeholder';
import { CellSelection } from '@tiptap/pm/tables';
import { Bold, Code, Heading2, Heading3, Italic, Link as LinkIcon, List, ListChecks, ListOrdered } from 'lucide-react';
import { cn } from '@/lib/utils';
import { articleKit } from './articleKit';
import { BlockHandle } from './BlockHandle';
import { slashMenu, type SlashActions } from './SlashMenu';
import './article.css';

/** The editor leaves an empty last line to type on, which a reader doesn't need. */
function trimmed(body: JSONContent | null): JSONContent | null {
  const content = [...(body?.content ?? [])];
  while (content.length > 1 && content.at(-1)!.type === 'paragraph' && !content.at(-1)!.content) content.pop();
  return body && { ...body, content };
}

interface Props {
  body: JSONContent | null;
  editable: boolean;
  onChange?: (body: JSONContent | null, text: string) => void;
  onReady?: (editor: Editor | null) => void;
  actions?: SlashActions;
}

export function ArticleText({ body, editable, onChange, onReady, actions }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const latest = useRef({ onChange, actions });
  latest.current = { onChange, actions };
  // Built once: new extensions would rebuild the editor on every keystroke.
  const [extensions] = useState(() => (onChange ? [
    ...articleKit(false),
    slashMenu(() => latest.current.actions!),
    Placeholder.configure({ includeChildren: true, placeholder: ({ node }) => (node.type.name === 'heading' ? 'Heading' : 'Write, or press / for blocks') }),
  ] : articleKit(true)));
  const editor = useEditor({
    extensions,
    content: onChange ? body : trimmed(body),
    editable,
    editorProps: { attributes: { class: 'article-text', ...(onChange ? { 'aria-label': 'Article text', role: 'textbox', 'aria-multiline': 'true' } : {}) } },
    onUpdate: ({ editor: e }) => latest.current.onChange?.(e.isEmpty ? null : e.getJSON(), e.getText({ blockSeparator: '\n' })),
  });
  useEffect(() => onReady?.(editor), [editor, onReady]);
  useEffect(() => { if (editor.isEditable !== editable) editor.setEditable(editable, false); }, [editor, editable]);
  return (
    <div ref={area} className={cn('relative', onChange && 'md:-ml-14 md:pl-14')}>
      {onChange && editable && <><Toolbar editor={editor} /><TableTools editor={editor} /><div className="md:absolute md:left-14 md:top-0"><BlockHandle editor={editor} area={area} /></div></>}
      <EditorContent editor={editor} />
    </div>
  );
}

const bar = 'flex items-center gap-0.5 rounded-[var(--radius-menu)] border border-[var(--line)] bg-popover p-1 text-sm text-popover-foreground shadow-[var(--menu-shadow)]';
// Clicking a tool must not take focus from the text.
const still = (e: React.MouseEvent) => e.preventDefault();

function Toolbar({ editor }: { editor: Editor }) {
  const on = useEditorState({ editor, selector: ({ editor: e }) => ({
    bold: e.isActive('bold'), italic: e.isActive('italic'), code: e.isActive('code'), link: e.isActive('link'), h2: e.isActive('heading', { level: 2 }), h3: e.isActive('heading', { level: 3 }),
    bullets: e.isActive('bulletList'), numbers: e.isActive('orderedList'), tasks: e.isActive('taskList'),
  }) });
  const [link, setLink] = useState<string | null>(null);
  const run = () => editor.chain().focus();
  const tool = (label: string, active: boolean, Icon: typeof Bold, onClick: () => void) => (
    <button type="button" aria-label={label} title={label} aria-pressed={active} onMouseDown={still} onClick={onClick}
      className={cn('flex h-8 w-8 items-center justify-center rounded hover:bg-[var(--sidebar-nav-bg-hover)]', active && 'text-[var(--brand-coral-ink)]')}><Icon className="h-4 w-4" /></button>
  );
  const applyLink = () => {
    const typed = link?.trim() ?? '';
    const href = /^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`;
    const chain = run().extendMarkRange('link');
    if (typed) chain.setLink({ href }).run(); else chain.unsetLink().run();
    setLink(null);
  };
  return (
    <BubbleMenu editor={editor} pluginKey="articleToolbar" options={{ placement: 'top', onHide: () => setLink(null) }}
      shouldShow={({ editor: e, state }) => e.isEditable && !state.selection.empty && !(state.selection instanceof CellSelection) && !e.isActive('codeBlock') && state.doc.textBetween(state.selection.from, state.selection.to).length > 0}>
      <div className={bar}>
        {link !== null ? (
          <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); applyLink(); }}>
            <input autoFocus aria-label="Web address" placeholder="Paste a web address" value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setLink(null); }} className="h-8 w-56 bg-transparent px-2 outline-none" />
            <button type="submit" className="h-8 rounded px-2 font-medium hover:bg-[var(--sidebar-nav-bg-hover)]">Apply</button>
          </form>
        ) : (
          <>
            {tool('Bold', on.bold, Bold, () => run().toggleBold().run())}
            {tool('Italic', on.italic, Italic, () => run().toggleItalic().run())}
            {tool('Code', on.code, Code, () => run().toggleCode().run())}
            {tool('Link', on.link, LinkIcon, () => setLink(String(editor.getAttributes('link').href ?? '')))}
            <span className="mx-1 h-5 w-px bg-[var(--line)]" aria-hidden />
            {tool('Heading', on.h2, Heading2, () => run().toggleHeading({ level: 2 }).run())}
            {tool('Small heading', on.h3, Heading3, () => run().toggleHeading({ level: 3 }).run())}
            {tool('Bulleted list', on.bullets, List, () => run().toggleBulletList().run())}
            {tool('Numbered list', on.numbers, ListOrdered, () => run().toggleOrderedList().run())}
            {tool('Checklist', on.tasks, ListChecks, () => run().toggleTaskList().run())}
          </>
        )}
      </div>
    </BubbleMenu>
  );
}

function TableTools({ editor }: { editor: Editor }) {
  const run = () => editor.chain().focus();
  const tool = (label: string, onClick: () => void) => <button key={label} type="button" onMouseDown={still} onClick={onClick} className="h-8 whitespace-nowrap rounded px-2 hover:bg-[var(--sidebar-nav-bg-hover)]">{label}</button>;
  return (
    <BubbleMenu editor={editor} pluginKey="articleTable" options={{ placement: 'top-start' }} shouldShow={({ editor: e, state }) => e.isEditable && e.isActive('table') && (state.selection.empty || state.selection instanceof CellSelection)}
      getReferencedVirtualElement={() => {
        const { node } = editor.view.domAtPos(editor.state.selection.from);
        const table = (node instanceof Element ? node : node.parentElement)?.closest('table');
        return table ? { getBoundingClientRect: () => table.getBoundingClientRect() } : null;
      }}>
      <div className={bar}>
        {tool('Add row', () => run().addRowAfter().run())}
        {tool('Add column', () => run().addColumnAfter().run())}
        {tool('Delete row', () => run().deleteRow().run())}
        {tool('Delete column', () => run().deleteColumn().run())}
        {tool('Delete table', () => run().deleteTable().run())}
      </div>
    </BubbleMenu>
  );
}
