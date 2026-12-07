/** An article's text: the editor, and the same document read-only. */

import { useEffect, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react';
import Placeholder from '@tiptap/extension-placeholder';
import { Bold, Heading2, Link as LinkIcon, List, ListOrdered } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { articleKit } from './articleKit';

const TEXT = cn(
  'text-sm leading-6 text-[var(--content-header-text)] outline-none break-words [&>*+*]:mt-4',
  '[&_h2]:text-lg [&_h2]:font-semibold [&_h3]:text-base [&_h3]:font-semibold',
  '[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li+li]:mt-1 [&_a]:text-[var(--brand-coral-ink)] [&_a]:underline',
  '[&_blockquote]:border-l-2 [&_blockquote]:border-[var(--line)] [&_blockquote]:pl-4',
);

export function ArticleText({ body }: { body: JSONContent }) {
  // Keyed by its content: the editor only reads `content` once.
  return <Reader key={JSON.stringify(body)} body={body} />;
}
function Reader({ body }: { body: JSONContent }) {
  const editor = useEditor({ extensions: [articleKit(true)], content: body, editable: false, // The editor leaves an empty last line to type on.
    editorProps: { attributes: { class: cn(TEXT, '[&>p:last-child:has(>br:only-child)]:hidden') } } });
  return <EditorContent editor={editor} />;
}

interface EditorProps {
  body: JSONContent | null;
  onChange: (body: JSONContent | null, text: string) => void;
  onReady: (editor: Editor | null) => void;
  locked: boolean;
}

export function ArticleEditor({ body, onChange, onReady, locked }: EditorProps) {
  const editor = useEditor({
    extensions: [articleKit(false), Placeholder.configure({
      placeholder: 'Write here, or attach files below.',
      emptyEditorClass: 'before:pointer-events-none before:float-left before:h-0 before:text-[var(--content-muted-text)] before:content-[attr(data-placeholder)]',
    })],
    content: body,
    editorProps: { attributes: { class: cn(TEXT, 'min-h-48 p-4'), 'aria-label': 'Article text', role: 'textbox', 'aria-multiline': 'true' } },
    onUpdate: ({ editor: e }) => onChange(e.isEmpty ? null : e.getJSON(), e.getText({ blockSeparator: '\n' })),
  });
  useEffect(() => onReady(editor), [editor, onReady]);
  useEffect(() => editor?.setEditable(!locked, false), [editor, locked]);
  return (
    <div className="rounded-md border border-input focus-within:ring-1 focus-within:ring-ring">
      {editor && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const on = useEditorState({ editor, selector: ({ editor: e }) => ({ heading: e.isActive('heading'), bold: e.isActive('bold'), bullets: e.isActive('bulletList'), numbers: e.isActive('orderedList'), link: e.isActive('link') }) });
  const run = () => editor.chain().focus();
  const tool = (label: string, active: boolean, Icon: typeof Bold, onClick?: () => void) => (
    <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} aria-pressed={active} onClick={onClick}
      className={cn('h-8 w-8', active && 'bg-[var(--sidebar-nav-bg-hover)] text-[var(--brand-coral-ink)]')}><Icon /></Button>
  );
  return (
    // Clicking a tool must not take focus: a quick Enter would press it again.
    <div className="flex gap-1 border-b border-[var(--line)] p-1" onMouseDown={(e) => { if ((e.target as HTMLElement).closest('button[aria-pressed]')) e.preventDefault(); }}>
      {tool('Heading', on.heading, Heading2, () => run().toggleHeading({ level: 2 }).run())}
      {tool('Bold', on.bold, Bold, () => run().toggleBold().run())}
      {tool('Bulleted list', on.bullets, List, () => run().toggleBulletList().run())}
      {tool('Numbered list', on.numbers, ListOrdered, () => run().toggleOrderedList().run())}
      <LinkTool editor={editor} trigger={tool('Link', on.link, LinkIcon)} />
    </div>
  );
}

function LinkTool({ editor, trigger }: { editor: Editor; trigger: React.ReactElement }) {
  const [open, setOpen] = useState(false);
  const [href, setHref] = useState('');
  const apply = () => {
    const url = href.trim() && (/^[a-z][a-z\d+.-]*:/i.test(href.trim()) ? href.trim() : `https://${href.trim()}`);
    const chain = editor.chain().focus().extendMarkRange('link');
    if (!url) chain.unsetLink().run();
    // With nothing selected there's nothing to turn into a link, so the address is the text.
    else if (editor.state.selection.empty && !editor.isActive('link')) chain.insertContent({ type: 'text', text: href.trim(), marks: [{ type: 'link', attrs: { href: url } }] }).run();
    else chain.setLink({ href: url }).run();
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={(o) => { if (o) setHref(editor.getAttributes('link').href ?? ''); setOpen(o); }}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 gap-2 p-2">
        <Input aria-label="Web address" placeholder="example.com" value={href} onChange={(e) => setHref(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } }} className="h-9" />
        <Button type="button" size="sm" onClick={apply}>Apply</Button>
      </PopoverContent>
    </Popover>
  );
}
