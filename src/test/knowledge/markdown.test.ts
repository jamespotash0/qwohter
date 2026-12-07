import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { articleKit } from '@/components/features/knowledge/articleKit';
import { fromMarkdown, toMarkdown } from '@/lib/knowledge/markdown';

const schema = getSchema([articleKit(false)]);
const round = (md: string) => toMarkdown(schema.nodeFromJSON(fromMarkdown(schema, md)));

describe('article markdown', () => {
  it('keeps headings, lists, bold and links through an AI edit', () => {
    const md = "## Before you quote\n\nAsk for the **ceiling height**.\n\n* Over 14': add a lift\n\n  * Check the floor\n\n* See [the spec](https://example.com/a)\n\n1. Measure\n\n2. Quote";
    expect(round(md).replace(/\n+/g, '\n')).toBe(md.replace(/\n+/g, '\n'));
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
