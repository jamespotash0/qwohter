import { describe, expect, it } from 'vitest';
import { MAX_ATTACHMENT_BYTES, attachmentFor, pdfName, signedEmails } from '@shared/signing/signed-email.ts';

const pdf = Uint8Array.from({ length: 100_003 }, (_, i) => (i * 31) % 256);
const base = { orgEmail: 'office@example.test', customerEmail: 'jane@example.test', proposalNumber: 'P1003', projectName: 'A & B', signerName: 'Jane <i>H</i>', pdfUrl: 'https://x/signed.pdf?token=1' };
const emails = (over: object = {}) => signedEmails({ ...base, attachment: attachmentFor('P1003', pdf), ...over });

describe('attachmentFor', () => {
  it('carries the exact bytes, whatever the length', () => {
    for (const n of [0, 1, 2, 3, 24_575, 24_576, 24_577, pdf.length]) {
      expect(Buffer.from(attachmentFor('P1003', pdf.subarray(0, n))!.content, 'base64').equals(Buffer.from(pdf.subarray(0, n)))).toBe(true);
    }
  });
  it('takes a file of 10 MB and leaves out a bigger one', () => {
    const big = new Uint8Array(MAX_ATTACHMENT_BYTES + 1).fill(7);
    expect(attachmentFor('P1003', big)).toBeNull();
    const full = attachmentFor('P1003', big.subarray(1))!;
    expect(Buffer.from(full.content, 'base64')).toHaveLength(MAX_ATTACHMENT_BYTES);
  });
});

describe('pdfName', () => {
  it('is the proposal number, safe as a file name', () => {
    expect(pdfName('P1003')).toBe('P1003 signed.pdf');
    expect(pdfName('P-1003.2')).toBe('P-1003.2 signed.pdf');
    expect(pdfName('../a/b\\c:"P1"\r\n<x>')).toBe('abcP1x signed.pdf');
    for (const n of [null, '', '///', '..']) expect(pdfName(n)).toBe('Proposal signed.pdf');
  });
});

describe('signedEmails', () => {
  it('attaches the PDF to the dealer and the customer, says so, and keeps the button', () => {
    const [dealer, customer] = emails();
    expect([dealer!.to, customer!.to]).toEqual([['office@example.test'], ['jane@example.test']]);
    expect(customer!.subject).toBe('Your Signed Proposal - P1003');
    expect(dealer!.subject).toContain('Signed by');
    for (const m of [dealer!, customer!]) {
      expect(m.attachments).toEqual([{ filename: 'P1003 signed.pdf', content: Buffer.from(pdf).toString('base64') }]);
      expect(m.html).toContain('The signed PDF is attached to this email.');
      expect(m.html).toContain('href="https://x/signed.pdf?token=1"');
      expect(m.html).not.toContain('too large');
      expect(m.html).not.toContain('<i>H');
    }
  });

  it('sends the link alone for a file too large to attach, and never claims an attachment', () => {
    for (const m of emails({ attachment: null })) {
      expect(m).not.toHaveProperty('attachments');
      expect(m.html).toContain('too large to attach');
      expect(m.html).toContain('7 days');
      expect(m.html).not.toContain('is attached');
      expect(m.html).toContain('href="https://x/signed.pdf?token=1"');
    }
  });

  it('leaves out a button that would go nowhere', () => {
    for (const m of emails({ pdfUrl: '' })) expect(m.html).not.toContain('href=');
  });
});
