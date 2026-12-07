import { describe, expect, it } from 'vitest';
import { printDocument } from '../../../supabase/functions/_shared/proposal-engine/print.ts';
import { closings, hostile } from './fixtures/closings.ts';

const LINE = `Signature: ${'_'.repeat(30)} Date: ${'_'.repeat(12)}`;
const who = { acceptedFor: 'Northwest Regional' };
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const words = (s: string | null) => (s ?? '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
// The printed document, split into what the dealer wrote and what we add.
const print = (body: string, opts: { acceptedFor?: string } = who) => {
  const { body: root } = parse(printDocument(body, 't', opts));
  const blocks = root.querySelectorAll('.sigblock');
  const last = root.lastElementChild;
  blocks.forEach((b) => b.remove());
  return { root, blocks, last, ours: [...(blocks[0]?.querySelectorAll('.accfor, .sigline, .printed') ?? [])].map((e) => e.textContent) };
};

describe('the customer\'s signature block', () => {
  for (const [name, body] of Object.entries({ ...closings, ...hostile })) {
    it(`${name}: our block is added once, whole, at the end of the page's body`, () => {
      const { blocks, last, ours } = print(body);
      expect(blocks).toHaveLength(1);
      expect(blocks[0]).toBe(last);
      expect(ours).toEqual(['Accepted for Northwest Regional', LINE, 'Printed name: ']);
    });
  }
  for (const [name, body] of Object.entries(closings)) {
    it(`${name}: every word of the closing stays, in order and in its element`, () => {
      const { root } = print(body);
      const before = parse(body).body;
      expect(words(root.textContent)).toBe(words(before.textContent));
      root.querySelectorAll('.rule, .brk').forEach((e) => e.replaceWith(...e.childNodes));
      const shape = (e: Element) => [...e.querySelectorAll('*')].map((x) => `${x.tagName}:${words(x.textContent)}`);
      expect(shape(root)).toEqual(shape(before));
    });
    it(`${name}: no blank in the closing is left as text`, () => {
      expect(print(body).root.textContent).not.toMatch(/__/);
    });
  }

  it('lands outside whatever tag soup the body leaves open', () => {
    const names = ['div', 'span', 'b', 'i', 'u', 'p', 'table', 'tr', 'td', 'th', 'tbody', 'thead', 'ul', 'li', 'h2', 'section', 'blockquote', 'a', 'font', 'caption', 'button', 'small'];
    let seed = 7;
    const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 1500; i++) {
      const body = Array.from({ length: 1 + pick(14) }, () => `<${pick(5) < 2 ? '/' : ''}${names[pick(names.length)]}>${pick(3) ? '' : 'x'}`).join('');
      const sig = parse(printDocument(body, 't', who)).querySelector('.sigline');
      expect(sig?.closest('.sigblock')?.parentElement?.tagName, body).toBe('BODY');
      // An unclosed <b> would otherwise be reopened inside our block.
      expect(sig?.children.length, body).toBe(0);
      expect(sig?.parentElement?.className, body).toBe('sigkeep');
    }
  }, 30_000);
  it('draws a blank as a rule of about its width, and leaves underscores inside words alone', () => {
    const { root } = print('<p>Deposit: ________ PART_NO_7</p>');
    expect(root.querySelector<HTMLElement>('.rule')?.style.width).toBe('4em');
    expect(root.textContent).toBe('Deposit:  PART_NO_7');
  });
  it('escapes the customer\'s name, draws blanks in it, and leaves "Accepted for" out when there is none', () => {
    expect(print('<p>x</p>', { acceptedFor: 'A & B <script>x</script>' }).ours[0]).toBe('Accepted for A & B <script>x</script>');
    expect(print('<p>x</p>', { acceptedFor: 'Signature ____' }).ours[0]).toBe('Accepted for Signature ');
    expect(print('<p>x</p>', { acceptedFor: '   ' }).ours).toEqual([LINE, 'Printed name: ']);
    expect(print('<p>x</p>', {}).ours).toEqual([LINE, 'Printed name: ']);
  });
});

describe('printDocument', () => {
  const doc = printDocument('<p>Hello</p>', 'Proposal <15565> & "Co"');
  it('is a complete letter-size document with the body inside', () => {
    expect(doc).toMatch(/^<!doctype html>/i);
    expect(doc).toContain('size: Letter');
    expect(doc).toContain('0.6in');
    expect(doc).toContain('<body><p>Hello</p><div class="sigblock">');
  });
  it('escapes the title', () => {
    expect(doc).toContain('<title>Proposal &lt;15565&gt; &amp; &quot;Co&quot;</title>');
  });
  it('repeats table headers and keeps rows whole', () => {
    expect(doc).toContain('table-header-group');
    expect(doc).toMatch(/tr[^{]*\{[^}]*break-inside:\s*avoid/);
    expect(doc).toMatch(/h1[^{]*\{[^}]*break-after:\s*avoid/);
  });
  it('numbers the pages', () => {
    expect(doc).toContain('counter(page)');
  });
  it('forbids everything but data: loads', () => {
    expect(doc).toMatch(/Content-Security-Policy[^>]*default-src 'none'/);
    expect(doc).toMatch(/img-src data:/);
  });
  it('lets only very long words break anywhere, so a price stays whole', () => {
    const out = printDocument(`<table><tr><td>${'XJ9'.repeat(60)}</td><td>$9,999.00</td></tr></table>`, 't');
    expect(out).toContain(`<span class="brk">${'XJ9'.repeat(60)}</span>`);
    expect(out).toContain('<td>$9,999.00</td>');
  });
});
