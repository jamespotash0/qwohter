import { describe, expect, it } from 'vitest';
import { hasSignatureMarker, printDocument } from '../../../supabase/functions/_shared/proposal-engine/print.ts';

describe('hasSignatureMarker', () => {
  it('finds the marker inside attribute-heavy markup', () => {
    expect(hasSignatureMarker('<div data-block="acceptance" class="a b" style="margin:0"><p class="sig" style="x:y">Signature: ________</p></div>')).toBe(true);
  });
  it('finds it when text sits around the line', () => {
    expect(hasSignatureMarker('<p>Authorized Signature:&nbsp;____ Date: ____</p>')).toBe(true);
  });
  it('does not find it when split between elements', () => {
    expect(hasSignatureMarker('<p><b>Signature:</b> ________</p>')).toBe(false);
    expect(hasSignatureMarker('<p>Signature</p><p>________</p>')).toBe(false);
  });
  it('does not find it with fewer than four underscores', () => {
    expect(hasSignatureMarker('<p>Signature: ___</p>')).toBe(false);
  });
  it('ignores markup that only looks like the marker', () => {
    expect(hasSignatureMarker('<p class="Signature ____">x</p>')).toBe(false);
    expect(hasSignatureMarker('<style>.Signature{} ____</style><p>hi</p>')).toBe(false);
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
  it('repeats table headers and keeps rows and the signature block whole', () => {
    expect(doc).toContain('table-header-group');
    expect(doc).toMatch(/tr[^{]*\{[^}]*break-inside:\s*avoid/);
    expect(doc).toContain('[data-block="acceptance"]');
    expect(doc).toMatch(/h1[^{]*\{[^}]*break-after:\s*avoid/);
  });
  it('numbers the pages', () => {
    expect(doc).toContain('counter(page)');
  });
  it('forbids everything but data: loads', () => {
    expect(doc).toMatch(/Content-Security-Policy[^>]*default-src 'none'/);
    expect(doc).toMatch(/img-src data:/);
  });
});
