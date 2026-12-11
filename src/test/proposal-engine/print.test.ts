import { describe, expect, it } from 'vitest';
import { BLANK, embeddedFonts, printDocument } from '../../../supabase/functions/_shared/proposal-engine/print.ts';
import { parseTemplate } from '../../../supabase/functions/_shared/proposal-engine/repeat.ts';
import { clash, closings, hostile, partNumbers } from './fixtures/closings.ts';

const LINE = `Signature: ${'_'.repeat(30)} Date: ${'_'.repeat(12)}`;
const who = { acceptedFor: 'Northwest Regional' };
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const words = (s: string | null) => (s ?? '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
// The printed document, split into what the dealer wrote and what we add.
const print = (body: string, opts: { acceptedFor?: string } = who) => {
  const { body: root } = parse(printDocument(body, 't', opts));
  const blocks = root.querySelectorAll('[data-qw="block"]');
  const last = root.lastElementChild;
  blocks.forEach((b) => b.remove());
  return { root, blocks, last, ours: [...(blocks[0]?.querySelectorAll('[data-qw="for"], [data-qw="line"], [data-qw="name"]') ?? [])].map((e) => e.textContent) };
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
      root.querySelectorAll('[data-qw]').forEach((e) => e.replaceWith(...e.childNodes));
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
      const sig = parse(printDocument(body, 't', who)).querySelector('[data-qw="line"]');
      expect(sig?.closest('[data-qw="block"]')?.parentElement?.tagName, body).toBe('BODY');
      // An unclosed <b> would otherwise be reopened inside our block.
      expect(sig?.children.length, body).toBe(0);
      expect(sig?.parentElement?.getAttribute('data-qw'), body).toBe('keep');
    }
  }, 30_000);
  it('draws a blank as a rule of about its width, and leaves underscores inside words alone', () => {
    const { root } = print('<p>Deposit: ________ PART_NO_7</p>');
    expect(root.querySelector<HTMLElement>(BLANK)?.style.width).toBe('4em');
    expect(root.textContent).toBe('Deposit:  PART_NO_7');
  });
  it('keeps underscores that belong to a part number, wherever its value ends', () => {
    for (const body of partNumbers) expect(print(body).root.textContent, body).toBe(parse(body.replace('>____<', '><')).body.textContent);
  });
  it('never takes a template\'s element for one of ours', () => {
    expect(() => parseTemplate('<p data-qw="block">a</p>')).toThrow(/data-qw/);
    for (const [name, body] of Object.entries(clash)) {
      const { root, blocks, ours } = print(body);
      expect([blocks.length, ours[1], root.querySelectorAll('[data-qw]').length], name).toEqual([1, LINE, 0]);
    }
    expect(printDocument('', 't')).not.toMatch(/\.(sigblock|sigkeep|sigline|accfor|printed|rule|brk)\b/);
  });
  // Real Chrome proves these work (browser.test.ts); this only notices them going missing in a run without it.
  it('carries the CSS that keeps the block visible, whole and stampable', () => {
    const css = parse(printDocument('', 't')).querySelector('style')?.textContent ?? '';
    expect(css).toMatch(/^@layer \{\n/); // first, and without a name
    const own = css.slice(0, css.indexOf('\n}')).split('\n');
    const rule = (selector: string) => own.filter((l) => l.startsWith(`${selector} {`)).join();
    expect(rule('[data-qw="block"], [data-qw="block"] *')).toMatch(/all: initial !important;.*display: block !important;.*font: 10pt\/1\.4 "Open Sans"/);
    expect(rule('[data-qw="keep"]')).toContain('display: inline-block !important');
    expect(rule('[data-qw="line"]')).toMatch(/white-space: nowrap !important;.*margin: 16pt 0 12pt !important/);
    expect(rule('[data-qw="rule"]')).toMatch(/display: inline-block !important;.*border-bottom: 1px solid/);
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
    expect(doc).toContain('<body><p>Hello</p><div data-qw="block">');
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
    expect(out).toContain(`<span data-qw="brk">${'XJ9'.repeat(60)}</span>`);
    expect(out).toContain('<td>$9,999.00</td>');
  });
});

describe('fonts', () => {
  it('keeps the embedded fonts a template names, then Open Sans', () => {
    expect(embeddedFonts('p{font-family:"Times New Roman", Times, serif;color:#000}')).toBe("p{font-family:'Times New Roman', 'Open Sans', sans-serif;color:#000}");
    expect(embeddedFonts('h1{font-family:arial}')).toBe("h1{font-family:'Arial', 'Open Sans', sans-serif}");
  });

  it('prints a font it has no copy of as the closest one it has', () => {
    expect(embeddedFonts('p{font-family:Georgia, serif}')).toBe("p{font-family:'Times New Roman', 'Open Sans', sans-serif}");
    expect(embeddedFonts('p{font-family:Garamond}')).toBe("p{font-family:'Open Sans', sans-serif}");
  });

  it("uses the template's font and alignment, but not for our signature block", () => {
    const out = printDocument('<style>body{font-family:"Times New Roman"}</style><p style="font-family: \'Calibri\'; text-align: right">Date:</p>', 't');
    expect(out).toContain("<style>body{font-family:'Times New Roman', 'Open Sans', sans-serif}</style>");
    expect(out).toContain('<p style="font-family: \'Calibri\', \'Open Sans\', sans-serif; text-align: right">');
    expect(out).not.toMatch(/font-family: "Open Sans", sans-serif !important|text-align: left !important/);
    expect(out).toMatch(/font: 10pt\/1\.4 "Open Sans", sans-serif !important/);
  });
});
