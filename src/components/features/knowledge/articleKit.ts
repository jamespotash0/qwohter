import type { Editor, Extensions } from '@tiptap/core';
import { Table } from '@tiptap/extension-table';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TableRow from '@tiptap/extension-table-row';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import StarterKit from '@tiptap/starter-kit';

// A Markdown cell is one line, so a cell here is one paragraph, and Enter breaks the line.
const cell = {
  content: 'paragraph',
  addKeyboardShortcuts(this: { editor: Editor; name: string }) { return { Enter: () => this.editor.isActive(this.name) && this.editor.commands.setHardBreak() }; },
};

/** What an article's text can contain. lib/knowledge/markdown.ts must be able to write each of these. */
export const articleKit = (openOnClick: boolean): Extensions => [
  // No underline: Markdown has none, so an AI edit would drop it.
  StarterKit.configure({ heading: { levels: [2, 3] }, underline: false, link: { openOnClick, HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } } }),
  TaskList, TaskItem.configure({ nested: true }),
  Table, TableRow, TableHeader.extend(cell), TableCell.extend(cell),
];
