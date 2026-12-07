import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { articleKit } from '@/components/features/knowledge/articleKit';
import { fromMarkdown, survives, toMarkdown } from '@/lib/knowledge/markdown';

const schema = getSchema(articleKit(false));
const round = (md: string) => toMarkdown(schema.nodeFromJSON(fromMarkdown(schema, md)));

describe('article markdown', () => {
  it('keeps headings, lists, bold and links through an AI edit', () => {
    const md = "## Before you quote\n\nAsk for the **ceiling height**.\n\n* Over 14': add a lift\n\n  * Check the floor\n\n* See [the spec](https://example.com/a)\n\n1. Measure\n\n2. Quote";
    expect(round(md).replace(/\n+/g, '\n')).toBe(md.replace(/\n+/g, '\n'));
  });
  it('keeps tables and checklists', () => {
    const table = '| Height | Crew |\n| --- | --- |\n| Over 14\' | 2 **people** |\n| a \\| b |  |';
    expect(round(table).trim()).toBe(table);
    const json = fromMarkdown(schema, '- [ ] Measure\n- [x] Ask for **height**\n  - [ ] twice');
    expect(json.content?.[0]).toMatchObject({ type: 'taskList', content: [{ attrs: { checked: false } }, { attrs: { checked: true } }] });
    expect(round('- [ ] Measure\n- [x] Quote').replace(/\n+/g, '\n').trim()).toBe('- [ ] Measure\n- [x] Quote');
    expect(fromMarkdown(schema, '- [cost per day?] lift').content?.[0]?.type).toBe('bulletList');
  });
  it.each([
    ['strikethrough', 'Over 14\' ~~add a lift~~ call first'],
    ['ten steps with sub-steps', Array.from({ length: 12 }, (_, i) => `${i + 1}. step ${i + 1}\n${i > 8 ? '    * sub\n' : ''}`).join('\n')],
    ['a break in a table cell', '| a | b |\n| --- | --- |\n| one<br>two | c |'],
    ['a break in a heading', '## one<br>two'],
    ['a line that looks like a list after a break', 'one<br>- two'],
    ['a paragraph that looks like a list', '1\\) not a list'],
    ['code holding a fence', '````\n```\nx\n```\n````'],
    ['a checklist inside a list', '* a\n\n  - [ ] b\n\n  - [x] c'],
    ['a list in a quote', '> * a\n>\n> * b'],
  ])('keeps %s', (_, md) => {
    const doc = fromMarkdown(schema, md);
    expect(fromMarkdown(schema, toMarkdown(schema.nodeFromJSON(doc)))).toEqual(doc);
    expect(survives(schema.nodeFromJSON(doc))).toBe(true);
  });
  it('reads those as what they are', () => {
    const type = (md: string) => fromMarkdown(schema, md).content!.map((n) => n.type);
    expect(type('one<br>- two')).toEqual(['paragraph']);
    expect(type('1\\) not a list')).toEqual(['paragraph']);
    expect(JSON.stringify(fromMarkdown(schema, '~~x~~'))).toContain('"strike"');
    expect(fromMarkdown(schema, Array.from({ length: 12 }, (_, i) => `${i + 1}. s\n${i > 8 ? '    * sub\n' : ''}`).join('\n')).content).toHaveLength(1);
  });
  it('knows when something would not survive, and ignores blank lines', () => {
    const p = (...content: object[]) => ({ type: 'paragraph', ...(content.length ? { content } : {}) });
    expect(survives(schema.nodeFromJSON({ type: 'doc', content: [p({ type: 'text', text: 'a' }), p(), p({ type: 'text', text: 'b' }), p()] }))).toBe(true);
    expect(survives(schema.nodeFromJSON({ type: 'doc', content: [p({ type: 'text', text: "14'", marks: [{ type: 'bold' }] }, { type: 'text', text: 'high' })] }))).toBe(false);
  });
  it('fits headings to the two levels articles have', () => {
    expect(fromMarkdown(schema, '# A\n\n##### B').content?.map((n) => n.attrs?.level)).toEqual([2, 3]);
  });
  it('treats HTML as text and drops unsafe links', () => {
    const json = JSON.stringify(fromMarkdown(schema, '<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1))'));
    expect(json).toContain('<img');
    expect(json).not.toContain('"link"');
  });
  it('reads anything the model writes, even what articles have no shape for', () => {
    for (const md of ['', '| a | b |\n|---|---|\n| 1 | 2 |', '![pic](https://x.test/a.png)', '```\ncode\n```', '---', '> quote', 'a  \nb']) expect(() => round(md)).not.toThrow();
  });
});
