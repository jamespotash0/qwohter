import { describe, expect, it } from 'vitest';
import { hasSignatureMarker, printDocument } from '../../../supabase/functions/_shared/proposal-engine/print.ts';

const U = '_'.repeat(30);
const sigLines = (html: string) => [...html.matchAll(/<div class="sigline">([^<]*)<\/div>/g)].map((m) => m[1]);
const bodyOf = (html: string) => html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
const text = (html: string) => bodyOf(html).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

describe('hasSignatureMarker', () => {
  it('finds a visible run with Signature and a blank, entities and case included', () => {
    expect(hasSignatureMarker('<div data-block="acceptance" class="a b" style="margin:0"><p class="sig" style="x:y">Signature: ________</p></div>')).toBe(true);
    expect(hasSignatureMarker(`<p>SIGNATURE: ${'&#95;'.repeat(12)}</p>`)).toBe(true);
    expect(hasSignatureMarker('<p>Signature: &lowbar;&#x5F;&#95;_</p>')).toBe(true);
  });
  it('does not find it when split between elements or too short', () => {
    expect(hasSignatureMarker('<p><b>Signature:</b> ________</p>')).toBe(false);
    expect(hasSignatureMarker('<p>Signature:<br>________</p>')).toBe(false);
    expect(hasSignatureMarker('<p>Signature: ___</p>')).toBe(false);
  });
  it('ignores markup and hidden parents that only look like a line', () => {
    expect(hasSignatureMarker('<p title="a>b Signature ____">x</p><style>.Signature{} ____</style><!-- Signature ____ -->')).toBe(false);
    expect(hasSignatureMarker(`<div style="display:none"><p>Signature: ${U}</p></div>`)).toBe(false);
    expect(hasSignatureMarker(`<style>.gone{display:none}</style><section class="x gone"><p>Signature: ${U}</p></section>`)).toBe(false);
    expect(hasSignatureMarker(`<div hidden><p>Signature: ${U}</p></div>`)).toBe(false);
    expect(hasSignatureMarker(`<style>.box{overflow:hidden}</style><div class="box"><p>Signature: ${U}</p></div>`)).toBe(true);
  });
});

// Text that the PDF scan would take as the place to sign: one run holding Signature and a blank.
const signHere = (html: string) => [...bodyOf(html).replace(/<style[\s\S]*?<\/style>/g, '').split(/<[^>]*>/)].filter((t) => /Signature/.test(t) && /_{4}/.test(t));

const closings: Record<string, string> = {
  plain: `<p>Signature: ${U} Date: ______</p>`,
  none: '<p>By signing you accept this proposal.</p>',
  two: `<p>Owner Signature: ${U}</p><p>Architect Signature: ${U}</p>`,
  dealerHeadingFirst: `<h4>Dealer</h4>\n<p>Signature: ${U}</p>\n<h4>Customer</h4>\n<p>Signature: ${U}</p>`,
  dealerHeadingLast: `<h4>Customer</h4>\n<p>Signature: ${U}</p>\n<h4>Dealer</h4>\n<p>Signature: ${U}</p>`,
  dealerOnly: `<p>Dealer Signature: ${U}</p>`,
  companyLine: `<p>Company: ____________</p><p>Signature: ${U}</p>`,
  headingAbove: `<h4>Contractor</h4>\n<p>Signature: ${U}</p>`,
  prefix: `<p>Authorized Signature: ${U}</p>`,
  columns: `<table><tr><th>Dealer</th><th>Customer</th></tr><tr><td>Signature: ${U}</td></tr></table>`,
  afterLine: `<p>Signature: ${U}</p><p>Submitted by Acme Walls</p>`,
  br: `<p>Customer Signature: ${U}<br>Dealer Signature: ${U}<br>Dealer name: ______</p>`,
  hiddenOnly: `<div style="display:none"><p>Signature: ${U}</p></div>`,
  respectfully: `<p>Respectfully submitted,</p><p>Signature: ${U}</p>`,
  acceptedBy: `<p>Accepted by (customer):</p><p>Signature: ${U} Date: ______</p>`,
  companyTitle: `<p>Company: ____________</p><p>Signature: ${U}</p><p>Title: ____</p>`,
  customerPrefix: `<p>Customer Signature: ${U} Date: ____</p>`,
  farUp: `<p>Respectfully submitted, Acme Walls</p><p>Thank you for the opportunity.</p><p>Signature: ${U}</p>`,
  deposit: `<p>Deposit received: ________</p><p>Signature: ${U}</p><p>Name: ____</p>`,
  entities: `<p>Signature: ${'&#95;'.repeat(20)}</p><p>Initials: ${'&lowbar;'.repeat(6)}</p>`,
};

describe('the place to sign', () => {
  for (const [name, body] of Object.entries(closings)) {
    it(`${name}: exactly one place to sign, and hasSignatureMarker agrees`, () => {
      const out = printDocument(body, 't', { acceptedFor: 'Northwest Regional' });
      expect(signHere(out)).toHaveLength(1);
      expect(hasSignatureMarker(out)).toBe(true);
    });
  }

  it('is the writer\'s own line, normalized in place, when it is the only one and unlabelled', () => {
    const out = printDocument(`<div data-block="x"><h3>Acceptance of proposal</h3><p>You accept.</p><p>Signature: ${'_'.repeat(24)} Date: ____</p><p>Name: ____</p></div>`, 't', { acceptedFor: 'Northwest Regional' });
    expect(sigLines(out)).toEqual(['Signature: ' + U + ' Date: ' + '_'.repeat(12)]);
    expect(out).not.toContain('class="sigblock"');
    expect(out).toContain('<p>You accept.</p><div class="sigline">');
    expect(text(out)).toContain('Name:');
  });
  it('keeps the words around it, and short labels travel with it', () => {
    const out = printDocument(`<p>Signature (print): ${U} Date: ${'_'.repeat(10)} thanks</p>`, 't');
    expect(sigLines(out)[0]).toMatch(/^Signature \(print\): _{30} Date: _{12}$/);
    expect(bodyOf(out)).toContain('<p> thanks</p>');
  });
  it('adds our own block, with the writer\'s text unchanged, in every other case', () => {
    for (const name of ['none', 'two', 'dealerHeadingFirst', 'dealerHeadingLast', 'dealerOnly', 'headingAbove', 'columns', 'br', 'hiddenOnly', 'respectfully']) {
      const out = printDocument(closings[name], 't', { acceptedFor: 'Northwest Regional' });
      expect(out, name).toContain('<div class="sigblock"><div class="accfor">Accepted for Northwest Regional</div><div class="sigline">Signature: ' + U + ' Date: ' + '_'.repeat(12) + '</div><div class="printed">Printed name: <span class="rule"');
      expect(bodyOf(out).indexOf('sigblock'), name).toBeGreaterThan(bodyOf(out).indexOf(closings[name].replace(/_{4,}/g, '').slice(0, 4)));
    }
  });
  it('writes our block only when a line is not the only one or names the seller (its own line, the line above, its column header, its row)', () => {
    const add = (b: string, o = {}) => printDocument(b, 't', o).includes('class="sigblock"');
    expect(add(`<p>Signature: ${U}</p>`)).toBe(false);
    expect(add(`<p>Acme Walls</p><p>Signature: ${U}</p>`)).toBe(false);
    expect(add(`<p>Acme Walls</p><p>Signature: ${U}</p>`, { sellerNames: ['Acme Walls'] })).toBe(true);
    expect(add(`<p>Acme Walls</p>\n\n<p>Signature: ${U}</p>`, { sellerNames: ['Acme Walls'] })).toBe(true);
    expect(add(`<p>Northwest Regional</p><p>Signature: ${U}</p>`, { acceptedFor: 'Northwest Regional' })).toBe(false);
    for (const customerWord of ['Accepted by (customer)', 'Acceptance', 'Client', 'Owner', 'Buyer', 'Purchaser', 'Authorized signature', 'Company', 'Title']) {
      expect(add(`<p>${customerWord}</p><p>Signature: ${U}</p>`), customerWord).toBe(false);
    }
    for (const sellerWord of ['Dealer', 'Contractor', 'Subcontractor', 'Seller', 'Vendor', 'Supplier', 'Installer', 'Submitted by', 'Respectfully submitted,', 'Proposed by', 'Prepared by', 'Sales representative', 'Our authorized signature', 'For us']) {
      expect(add(`<p>${sellerWord}</p><p>Signature: ${U}</p>`), sellerWord).toBe(true);
      expect(add(`<p>${sellerWord} Signature: ${U}</p>`), `${sellerWord} on the line`).toBe(true);
    }
    // not what a reader sees as its label: further up, or a paragraph
    expect(add(`<p>Respectfully submitted, Acme Walls</p><p>Thank you.</p><p>Signature: ${U}</p>`)).toBe(false);
    expect(add(`<p>${'The dealer will install the walls as described. '.repeat(3)}</p><p>Signature: ${U}</p>`)).toBe(false);
    // table: its column header and its row
    expect(add(`<table><tr><th>Dealer</th><th>Customer</th></tr><tr><td>Signature: ${U}</td><td>x</td></tr></table>`)).toBe(true);
    expect(add(`<table><tr><th>Dealer</th><th>Customer</th></tr><tr><td>Notes</td><td>Signature: ${U}</td></tr></table>`)).toBe(false);
    expect(add(`<table><tr><td>Dealer: Acme</td><td>Signature: ${U}</td></tr></table>`)).toBe(true);
  });
  it('keeps short words in front of the line with it, and a table cell\'s only line where it is', () => {
    const out = printDocument(`<div data-block="x"><p>Customer Signature: ${U} Date: ____</p><p>Name: ____</p></div>`, 't');
    expect(sigLines(out)).toEqual(['Customer Signature: ' + U + ' Date: ' + '_'.repeat(12)]);
    expect(bodyOf(out)).toContain('<div data-block="x"><div class="sigline">Customer Signature:');
    const cell = printDocument(`<table><tr><td>Signature: ${U}</td></tr></table>`, 't');
    expect(bodyOf(cell)).toMatch(/^<table><tr><td><div class="sigline">Signature: _{30} Date: _{12}<\/div><\/td><\/tr><\/table>$/);
  });
  it('draws every other blank as a rule of the same width, words unchanged', () => {
    const out = printDocument(closings.deposit, 't');
    expect(bodyOf(out)).toContain('<p>Deposit received: <span class="rule" style="width:4.0em"></span></p>');
    expect(bodyOf(out)).toContain('<p>Name: <span class="rule"');
    const ent = bodyOf(printDocument(closings.entities, 't'));
    expect(ent).toContain('Initials: <span class="rule" style="width:3.0em"></span>');
  });
  it('writes the customer\'s name escaped, leaves "Accepted for" out when empty, and lets a long name wrap', () => {
    expect(printDocument('<p>x</p>', 't', { acceptedFor: 'A & B <script>x</script>' })).toContain('Accepted for A &amp; B &lt;script&gt;x&lt;/script&gt;');
    expect(printDocument('<p>x</p>', 't', { acceptedFor: '   ' })).not.toContain('Accepted for');
    expect(printDocument('<p>x</p>', 't')).not.toContain('class="accfor"');
    expect(printDocument('<p>x</p>', 't', { acceptedFor: 'W'.repeat(300) })).toContain('<div class="accfor">Accepted for ' + 'W'.repeat(300));
    expect(printDocument('<p>x</p>', 't')).toMatch(/\.accfor[^}]*overflow-wrap: anywhere/);
  });
  it('moves out of a table, row and all', () => {
    const out = printDocument(`<div data-block="x"><table><tr><td style="width:120px">Signature: ${U}</td><td>Terms</td></tr></table><p>after</p></div>`, 't');
    expect(out).toMatch(/<\/table><div class="sigline">[^<]*<\/div><p>after<\/p>/);
  });
  it('handles text outside any element and unclosed paragraphs', () => {
    expect(sigLines(printDocument(`Signature: ${U}`, 't'))).toHaveLength(1);
    expect(signHere(printDocument(`<div data-block="a"><p>One<p>Signature: ${U}<p>Two</div>`, 't'))).toHaveLength(1);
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
