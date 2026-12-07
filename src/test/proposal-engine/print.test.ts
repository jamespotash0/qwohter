import { describe, expect, it } from 'vitest';
import { hasSignatureMarker, printDocument } from '../../../supabase/functions/_shared/proposal-engine/print.ts';

const U = '_'.repeat(30);
const sigLines = (html: string) => [...html.matchAll(/<div class="sigline">([^<]*)<\/div>/g)].map((m) => m[1]);
const bodyOf = (html: string) => html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
const text = (html: string) => bodyOf(html).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

describe('hasSignatureMarker', () => {
  it('finds the marker inside attribute-heavy markup', () => {
    expect(hasSignatureMarker('<div data-block="acceptance" class="a b" style="margin:0"><p class="sig" style="x:y">Signature: ________</p></div>')).toBe(true);
  });
  it('finds it with text before it, entities, uppercase and a long run of blanks', () => {
    expect(hasSignatureMarker('<p>Accepted for Northwest Regional Medical Center by J. Smith. Signature: ' + '_'.repeat(90) + '</p>')).toBe(true);
    expect(hasSignatureMarker('<p>Authorized Signature:&nbsp;____ Date: ____</p>')).toBe(true);
    expect(hasSignatureMarker(`<p>SIGNATURE: ${U}</p>`)).toBe(true);
    expect(hasSignatureMarker(`<p>Signature: ${'&#95;'.repeat(12)}</p>`)).toBe(true);
    expect(hasSignatureMarker('<p>Signature: &lowbar;&#x5F;&#95;_</p>')).toBe(true);
  });
  it('does not find it when split between elements or too short', () => {
    expect(hasSignatureMarker('<p><b>Signature:</b> ________</p>')).toBe(false);
    expect(hasSignatureMarker('<p>Signature</p><p>________</p>')).toBe(false);
    expect(hasSignatureMarker('<p>Signature:<br>________</p>')).toBe(false);
    expect(hasSignatureMarker('<p>Signature: ___</p>')).toBe(false);
  });
  it('ignores markup that only looks like the marker', () => {
    expect(hasSignatureMarker('<p class="Signature ____">x</p>')).toBe(false);
    expect(hasSignatureMarker('<p title="a>b Signature ____">x</p>')).toBe(false);
    expect(hasSignatureMarker('<style>.Signature{} ____</style><p>hi</p><!-- Signature ____ -->')).toBe(false);
  });
  it('is false when the only line is the dealer\'s', () => {
    expect(hasSignatureMarker(`<p>Dealer Signature: ${U}</p>`)).toBe(false);
    expect(hasSignatureMarker(`<p>Submitted by:</p><p>Signature: ${U}</p>`)).toBe(false);
    expect(hasSignatureMarker(`<p>Signature: ${U}</p>`, { sellerNames: ['Acme Walls'] })).toBe(true);
    expect(hasSignatureMarker(`<p>Acme Walls Signature: ${U}</p>`, { sellerNames: ['Acme Walls'] })).toBe(false);
  });
});

describe('the customer signature line', () => {
  it('becomes one normalized line of its own after the block it sat in, words around it unchanged', () => {
    const body = `<div data-block="acceptance"><p>Accepted for Northwest Regional by J. Smith. Signature: ${'_'.repeat(24)} (witness copy)</p><p>Name: ____</p></div>`;
    const out = printDocument(body, 't');
    expect(sigLines(out)).toEqual(['Signature: ' + U + ' Date: ' + '_'.repeat(12)]);
    expect(out).toContain('<p>Accepted for Northwest Regional by J. Smith.  (witness copy)</p><div class="sigline">');
    expect(out).toContain('</div><p>Name: ____</p></div></div>');
    expect(out).toMatch(/<div class="keep"><div data-block="acceptance">/);
  });
  it('keeps a short label and a date blank\'s words', () => {
    const out = printDocument(`<p>Authorized Signature (print): ${U} Signing date - Date: ${'_'.repeat(10)}</p>`, 't');
    expect(sigLines(out)[0]).toMatch(/^Signature \(print\): _{30} Date: _{12}$/);
  });
  it('works with <br>-separated lines', () => {
    const out = printDocument(`<div data-block="x"><p>By signing you accept.<br>Signature: ${U} Date: ______<br>Name: ____ Title: ____</p></div>`, 't');
    expect(sigLines(out)).toHaveLength(1);
    expect(text(out)).toContain('By signing you accept.Name: ____ Title: ____');
  });
  it('moves out of a table, row and all', () => {
    const out = printDocument(`<div data-block="x"><table><tr><td style="width:120px">Signature: ${U}</td><td>Date: ______</td></tr></table><p>after</p></div>`, 't');
    expect(out).toMatch(/<\/table><div class="sigline">[^<]*<\/div><p>after<\/p>/);
  });
  it('picks the customer\'s line whether the dealer\'s comes first or last, and draws the dealer\'s', () => {
    const first = printDocument(`<p>Dealer Signature: ${U} Date: ______</p><p>Customer Signature: ${U} Date: ______</p>`, 't');
    expect(sigLines(first)).toHaveLength(1);
    expect(bodyOf(first)).toContain('<p>Dealer Signature: <span class="rule"');
    expect(bodyOf(first)).not.toMatch(/Dealer Signature: _/);
    const last = printDocument(`<p>Customer Signature: ${U} Date: ______</p><p>Contractor Signature: ${U}</p>`, 't');
    expect(sigLines(last)).toHaveLength(1);
    expect(bodyOf(last)).toMatch(/Contractor Signature: <span class="rule"/);
    expect(bodyOf(last)).not.toMatch(/Customer Signature: _/);
  });
  it('is left alone when there is only the dealer\'s line', () => {
    const out = printDocument(`<p>Dealer Signature: ${U}</p>`, 't');
    expect(sigLines(out)).toEqual([]);
    expect(out).toContain(`Dealer Signature: ${U}`);
  });
  it('wraps whatever block it sat in, whatever it is named', () => {
    const out = printDocument(`<section data-block="closing-notes"><h3>Accept</h3><p>Signature: ${U}</p></section>`, 't');
    expect(out).toMatch(/<div class="keep"><section data-block="closing-notes">/);
  });
  it('handles text outside any element and unclosed paragraphs', () => {
    expect(sigLines(printDocument(`Signature: ${U}`, 't'))).toHaveLength(1);
    const out = printDocument(`<div data-block="a"><p>One<p>Signature: ${U}<p>Two</div>`, 't');
    expect(out).toContain('<p>One<p>');
    expect(out).toMatch(/<p>One<p><p>Two<\/div>|<p>One<p><div class="sigline">/);
    expect(text(out)).toContain('OneSignature');
  });
});

describe('printDocument', () => {
  const doc = printDocument('<p>Hello</p>', 'Proposal <15565> & "Co"');
  it('is a complete letter-size document with the body inside', () => {
    expect(doc).toMatch(/^<!doctype html>/i);
    expect(doc).toContain('size: Letter');
    expect(doc).toContain('0.6in');
    expect(doc).toContain('<body><p>Hello</p></body>');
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
