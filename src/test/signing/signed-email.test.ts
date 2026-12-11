import { describe, expect, it } from 'vitest';
import { MAX_ATTACHMENT_BYTES, attachmentFor, creatorEmail, pdfName, signedEmails, signedRecipients } from '@shared/signing/signed-email.ts';

const pdf = Uint8Array.from({ length: 100_003 }, (_, i) => (i * 31) % 256);
const base = { dealerEmail: 'office@example.test', customerEmail: 'jane@example.test', proposalNumber: 'P1003', projectName: 'A & B', signerName: 'Jane <i>H</i>', pdfUrl: 'https://x/signed.pdf?token=1' };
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

  it("heads the customer's copy with the dealer's name, escaped", () => {
    const [, customer] = emails({ organizationName: 'Walls & <b>Co</b>' });
    expect(customer!.html).toContain('Walls &amp; &lt;b&gt;Co&lt;/b&gt;');
    expect(customer!.html).toContain('through Qwohter');
  });

  it('writes subjects as plain text on one line', () => {
    const [dealer, customer] = emails({ signerName: "Pat O'Brien\r\nBcc: x@y.co", proposalNumber: 'P&1\n2' });
    expect(dealer!.subject).toBe("✓ Proposal P&1 2 Signed by Pat O'Brien Bcc: x@y.co");
    expect(customer!.subject).toBe('Your Signed Proposal - P&1 2');
  });

  it("sends only the customer's when there is no dealer address", () => {
    expect(emails({ dealerEmail: null }).map((m) => m.to)).toEqual([['jane@example.test']]);
  });

  it('leaves out a button that would go nowhere', () => {
    for (const m of emails({ pdfUrl: '' })) expect(m.html).not.toContain('href=');
  });
});

describe('signedRecipients', () => {
  const sender = { id: 's', email: 'sam@dealer.test', full_name: 'Sam' }, creator = { id: 'c', email: 'cho@dealer.test', full_name: 'Cho' };
  const pick = (over: object = {}) => {
    const r = signedRecipients({ customerEmail: 'jane@example.test', sender, creator, creatorWantsEmail: true, ...over });
    return [r.dealerEmail, r.creator?.email ?? null];
  };
  it('tells the sender, and the creator when that is someone else', () => {
    expect(pick()).toEqual(['sam@dealer.test', 'cho@dealer.test']);
    expect(pick({ creator: sender })).toEqual(['sam@dealer.test', null]);
    expect(pick({ creatorWantsEmail: false })).toEqual(['sam@dealer.test', null]);
  });
  it("falls back to the creator, once, whatever their preference for the extra email", () => {
    for (const s of [null, { ...sender, email: null }, { ...sender, email: ' ' }]) {
      expect(pick({ sender: s })).toEqual(['cho@dealer.test', null]);
      expect(pick({ sender: s, creatorWantsEmail: false })).toEqual(['cho@dealer.test', null]);
    }
  });
  it("never uses the customer's address for the dealer", () => {
    expect(pick({ sender: null, creator: null })).toEqual([null, null]);
  });
  it('sends one email per person, whatever the casing', () => {
    expect(pick({ creator: { ...creator, email: 'SAM@Dealer.test' } })).toEqual(['sam@dealer.test', null]);
    expect(pick({ customerEmail: 'Sam@dealer.test' })).toEqual([null, 'cho@dealer.test']);
    expect(pick({ customerEmail: 'CHO@dealer.test' })).toEqual(['sam@dealer.test', null]);
    expect(pick({ customerEmail: 'Sam@dealer.test', creator: sender })).toEqual([null, null]);
  });
});

describe('creatorEmail', () => {
  const mail = (over: object = {}) => creatorEmail({
    to: 'cho@dealer.test', name: 'Cho <b>', signerName: "Pat O'Brien\n", signerEmail: 'pat@example.test', proposalNumber: 'P&1', pdfUrl: 'https://x/1', attachment: attachmentFor('P&1', pdf), ...over,
  });
  it('greets by name, attaches the PDF and escapes what people typed', () => {
    const m = mail();
    expect([m.to, m.subject, m.attachments?.length]).toEqual([['cho@dealer.test'], "Pat O'Brien signed P&1!", 1]);
    expect(m.html).toContain('Hi Cho &lt;b&gt;,');
    expect(m.html).toContain('is attached');
    expect(mail({ name: null }).html).toContain('Hi there,');
  });
  it('claims no attachment or link it does not have', () => {
    const m = mail({ attachment: null, pdfUrl: '' });
    expect(m).not.toHaveProperty('attachments');
    expect(m.html).not.toContain('is attached');
    expect(m.html).not.toContain('View Signed Document');
  });
});
