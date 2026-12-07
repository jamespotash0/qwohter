/** Article text to and from Markdown, which is how the AI reads and writes it. What doesn't survive the trip is lost from the article. */

import type { JSONContent } from '@tiptap/core';
import { defaultMarkdownParser, defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer } from '@tiptap/pm/markdown';
import type { Node, Schema } from '@tiptap/pm/model';

const { nodes, marks } = defaultMarkdownSerializer;

const serializer = new MarkdownSerializer({
  paragraph: nodes.paragraph!, heading: nodes.heading!, blockquote: nodes.blockquote!, listItem: nodes.list_item!, text: nodes.text!,
  horizontalRule: nodes.horizontal_rule!, bulletList: nodes.bullet_list!,
  // Markdown's own breaks don't work in headings and table cells.
  hardBreak: (state) => state.write('<br>'),
  orderedList: (state, node) => {
    const start = Number(node.attrs.start ?? 1);
    // Sub-items must line up past the widest number, or "10." drops them out of the list.
    const width = String(start + node.childCount - 1).length;
    state.renderList(node, ' '.repeat(width + 2), (i) => `${String(start + i).padStart(width)}. `);
  },
  taskList: (state, node) => state.renderList(node, '  ', (i) => `- [${node.child(i).attrs.checked ? 'x' : ' '}] `),
  taskItem: nodes.list_item!,
  codeBlock: (state, node) => {
    const fence = '`'.repeat(Math.max(3, ...[...node.textContent.matchAll(/`+/g)].map((m) => m[0].length + 1)));
    state.write(`${fence}\n`);
    state.text(node.textContent, false);
    state.write('\n');
    state.write(fence);
    state.closeBlock(node);
  },
  table: (state, node) => {
    node.forEach((row, _, i) => {
      const cells: string[] = [];
      row.forEach((c) => cells.push(serializer.serialize(c).trim().replace(/\n+/g, '<br>').replace(/\|/g, '\\|')));
      state.write(`| ${cells.join(' | ')} |\n`);
      if (!i) state.write(`|${' --- |'.repeat(cells.length)}\n`);
    });
    state.closeBlock(node);
  },
}, { bold: marks.strong!, italic: marks.em!, link: marks.link!, code: marks.code!, strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true } },
// "1) " starts a list too, and only "1. " is escaped already.
{ escapeExtraCharacters: /(?<=^\s*\d+)\)(?=\s)/g });

export const toMarkdown = (doc: Node) => serializer.serialize(doc);

/** The default tokenizer keeps HTML as text and drops javascript: links. */
const markdown = defaultMarkdownParser.tokenizer.enable(['table', 'strikethrough']);
// A cell holds a paragraph here, but bare text in Markdown.
const tokenizer = {
  parse: (text: string, env: object) => markdown.parse(text, env).flatMap((t, i, all) => {
    const type = all[i - 1]?.type;
    if (t.type !== 'inline' || (type !== 'td_open' && type !== 'th_open')) return [t];
    const wrap = (kind: string, nesting: 1 | 0 | -1) => Object.assign(Object.create(Object.getPrototypeOf(t)), t, { type: kind, nesting, children: null, content: '' });
    return [wrap('paragraph_open', 1), t, wrap('paragraph_close', -1)];
  }),
} as unknown as typeof markdown;

const BOX = /^\[([ xX])\](?:\s+|$)/;
/** Turns written <br>s into breaks, and lists where every item starts with a box into checklists. */
function tidy(n: JSONContent): JSONContent {
  if (!n.content || n.type === 'codeBlock') return n;
  const content = n.content.flatMap((c): JSONContent[] => {
    if (c.type !== 'text' || !/<br\s*\/?>/i.test(c.text!) || c.marks?.some((m) => m.type === 'code')) return [tidy(c)];
    return c.text!.split(/<br\s*\/?>/i).flatMap((text, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...(text ? [{ ...c, text }] : [])]);
  });
  const first = (item: JSONContent) => item.content?.[0]?.content?.[0]?.text ?? '';
  if (n.type !== 'bulletList' || !content.every((i) => BOX.test(first(i)))) return { ...n, content };
  return {
    type: 'taskList',
    content: content.map((item) => {
      const [para, ...rest] = item.content!;
      const [text, ...inline] = para!.content!;
      const left = text!.text!.replace(BOX, '');
      const words = [...(left ? [{ ...text, text: left }] : []), ...inline];
      return { type: 'taskItem', attrs: { checked: /^\[x/i.test(text!.text!) }, content: [{ type: 'paragraph', ...(words.length ? { content: words } : {}) }, ...rest] };
    }),
  };
}

export function fromMarkdown(schema: Schema, text: string): JSONContent {
  const parser = new MarkdownParser(schema, tokenizer, {
    paragraph: { block: 'paragraph' }, blockquote: { block: 'blockquote' }, list_item: { block: 'listItem' }, bullet_list: { block: 'bulletList' },
    ordered_list: { block: 'orderedList', getAttrs: (t) => ({ start: Number(t.attrGet('start') ?? 1) }) },
    heading: { block: 'heading', getAttrs: (t) => ({ level: t.tag === 'h1' || t.tag === 'h2' ? 2 : 3 }) },
    code_block: { block: 'codeBlock', noCloseToken: true }, fence: { block: 'codeBlock', noCloseToken: true },
    hr: { node: 'horizontalRule' }, hardbreak: { node: 'hardBreak' },
    table: { block: 'table' }, thead: { ignore: true }, tbody: { ignore: true }, tr: { block: 'tableRow' }, th: { block: 'tableHeader' }, td: { block: 'tableCell' },
    // Articles have no pictures in their text.
    image: { ignore: true, noCloseToken: true },
    em: { mark: 'italic' }, strong: { mark: 'bold' }, s: { mark: 'strike' }, code_inline: { mark: 'code', noCloseToken: true }, link: { mark: 'link', getAttrs: (t) => ({ href: t.attrGet('href') }) },
  });
  const doc = parser.parse(text);
  return doc.childCount ? tidy(doc.toJSON()) : { type: 'doc', content: [{ type: 'paragraph' }] };
}

const blank = (n: JSONContent) => n.type === 'paragraph' && !n.content?.length;
/** What matters about a document: blank lines and a link's fixed attributes don't. */
function essence(n: JSONContent): unknown {
  const content = (n.content ?? []).filter((c, _, all) => !blank(c) || all.every(blank)).map(essence);
  return [n.type, n.text, n.type === 'heading' ? n.attrs?.level : n.type === 'taskItem' ? n.attrs?.checked : n.type === 'orderedList' ? n.attrs?.start : null,
    (n.marks ?? []).map((m) => `${m.type} ${m.attrs?.href ?? ''}`).sort(), content];
}
/** Whether the AI would get, and could give back, the article exactly as it is. */
export const survives = (doc: Node) =>
  JSON.stringify(essence(doc.toJSON())) === JSON.stringify(essence(doc.type.schema.nodeFromJSON(fromMarkdown(doc.type.schema, toMarkdown(doc))).toJSON()));
