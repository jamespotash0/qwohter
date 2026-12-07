/** Article text to and from Markdown, which is how the AI reads and writes it. */

import type { JSONContent } from '@tiptap/core';
import { defaultMarkdownParser, defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer } from '@tiptap/pm/markdown';
import type { Node, Schema } from '@tiptap/pm/model';

const { nodes, marks } = defaultMarkdownSerializer;
const plain = { open: '', close: '' };
const serializer = new MarkdownSerializer({
  paragraph: nodes.paragraph!, heading: nodes.heading!, blockquote: nodes.blockquote!, listItem: nodes.list_item!, text: nodes.text!,
  horizontalRule: nodes.horizontal_rule!, hardBreak: nodes.hard_break!, bulletList: nodes.bullet_list!,
  orderedList: (state, node) => { const start = Number(node.attrs.start ?? 1); state.renderList(node, '   ', (i) => `${start + i}. `); },
  codeBlock: (state, node) => { state.write('```\n'); state.text(node.textContent, false); state.ensureNewLine(); state.write('```'); state.closeBlock(node); },
}, { bold: marks.strong!, italic: marks.em!, link: marks.link!, code: marks.code!, underline: plain, strike: plain });

export const toMarkdown = (doc: Node) => serializer.serialize(doc);

/** The default tokenizer keeps HTML as text and drops javascript: links. */
export function fromMarkdown(schema: Schema, text: string): JSONContent {
  const parser = new MarkdownParser(schema, defaultMarkdownParser.tokenizer, {
    paragraph: { block: 'paragraph' }, blockquote: { block: 'blockquote' }, list_item: { block: 'listItem' }, bullet_list: { block: 'bulletList' },
    ordered_list: { block: 'orderedList', getAttrs: (t) => ({ start: Number(t.attrGet('start') ?? 1) }) },
    heading: { block: 'heading', getAttrs: (t) => ({ level: t.tag === 'h1' || t.tag === 'h2' ? 2 : 3 }) },
    code_block: { block: 'codeBlock', noCloseToken: true }, fence: { block: 'codeBlock', noCloseToken: true },
    hr: { node: 'horizontalRule' }, hardbreak: { node: 'hardBreak' },
    // Articles have no pictures in their text.
    image: { ignore: true, noCloseToken: true },
    em: { mark: 'italic' }, strong: { mark: 'bold' }, code_inline: { mark: 'code', noCloseToken: true }, link: { mark: 'link', getAttrs: (t) => ({ href: t.attrGet('href') }) },
  });
  const doc = parser.parse(text);
  return doc.childCount ? doc.toJSON() : { type: 'doc', content: [{ type: 'paragraph' }] };
}
