import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOCKED } from '@shared/bid/lock.ts';
import { price } from '@shared/bid/pricing.ts';
import type { PricingOp, Snapshot } from '@shared/bid/types.ts';
import { sendSigningEmail } from '@shared/signing/email.ts';
import { CHANGED, STALE, earlierEmail, sendIssues, sendRefusal, sendRequest, signingOrigin } from '@shared/signing/send.ts';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const body = (over: object = {}) => ({
  proposalId: id(1), variationId: id(2), versionId: id(3), renderId: id(4), client: { name: ' Jane ', email: ' jane@example.test ', company: ' ' }, ...over,
});

describe('sendRequest', () => {
  it('trims, defaults to 30 days and keeps known fields only', () => {
    expect(sendRequest({ ...body(), totalCents: 1 })).toEqual({
      proposalId: id(1), variationId: id(2), versionId: id(3), renderId: id(4), client: { name: 'Jane', email: 'jane@example.test', company: null }, message: null, expiresInDays: 30,
    });
    expect(sendRequest(body({ message: ' Hi ', expiresInDays: 7 }))).toMatchObject({ message: 'Hi', expiresInDays: 7 });
  });

  it('refuses ids that are not ids', () => {
    for (const k of ['proposalId', 'variationId', 'versionId', 'renderId']) {
      for (const v of [undefined, 'x', 5]) expect(sendRequest(body({ [k]: v }))).toEqual({ error: `${k} is required` });
    }
    expect(sendRequest(null)).toHaveProperty('error');
  });

  it('refuses addresses that would not arrive or would reach someone else', () => {
    for (const email of ['', 'jane', 'jane@', 'jane@host', 'a@b.co, c@d.co', 'a@b.co\nBcc: c@d.co', 'Jane <a@b.co>', 'a b@c.co', undefined, 4, `${'a'.repeat(250)}@b.co`]) {
      expect(sendRequest(body({ client: { name: 'Jane', email } }))).toEqual({ error: "Enter the customer's email address." });
    }
  });

  it('needs a name, and sane lengths and days', () => {
    expect(sendRequest(body({ client: { name: ' ', email: 'a@b.co' } }))).toEqual({ error: "Enter the customer's name." });
    expect(sendRequest(body({ client: { name: 'x'.repeat(201), email: 'a@b.co' } }))).toHaveProperty('error');
    expect(sendRequest(body({ message: 'x'.repeat(5001) }))).toHaveProperty('error');
    for (const expiresInDays of [0, -1, 1.5, 366, '7', NaN]) expect(sendRequest(body({ expiresInDays }))).toEqual({ error: 'The link can stay open for 1 to 365 days.' });
  });
});

describe('signingOrigin', () => {
  it('is the app, whatever the request says', () => {
    expect(signingOrigin('https://www.qwohter.com/', 'https://evil.example')).toBe('https://www.qwohter.com');
    expect(signingOrigin('https://www.qwohter.com', 'http://localhost:8092')).toBe('https://www.qwohter.com');
    expect(signingOrigin(undefined, 'http://localhost:8092')).toBe('https://www.qwohter.com');
  });
  it('follows a local request only when the app is local', () => {
    expect(signingOrigin('http://localhost:8092', 'http://localhost:5173')).toBe('http://localhost:5173');
    expect(signingOrigin('http://localhost:8092', 'http://127.0.0.1:5173')).toBe('http://127.0.0.1:5173');
    for (const o of [null, 'https://evil.example', 'http://localhost.evil.example', 'null']) expect(signingOrigin('http://localhost:8092', o)).toBe('http://localhost:8092');
  });
});

describe('sendRefusal', () => {
  it("puts the database's answers into a dealer's words", () => {
    expect(sendRefusal('stale version')).toEqual({ status: 409, error: STALE });
    expect(sendRefusal('total does not match this version')).toEqual({ status: 409, error: STALE });
    expect(sendRefusal('document does not match this version and variation')).toEqual({ status: 409, error: CHANGED });
    expect(sendRefusal(LOCKED)).toEqual({ status: 409, error: LOCKED });
  });
  it('never repeats anything else', () => {
    expect(sendRefusal('duplicate key value violates "x"')).toEqual({ status: 502, error: "The proposal wasn't sent. Try again." });
  });
});

describe('sendIssues', () => {
  const snapshot: Snapshot = {
    variations: [{ id: 'v', name: 'Base', sort: 0 }],
    lines: [{ id: 'l', variationId: 'v', manufacturer: 'M', partNumber: 'P', description: 'Wall', options: [], tag: null, productType: null, specSection: null, quantity: 1, unit: 'ea', netUnitCents: 10000, netExtCents: 10000, category: 'product', status: 'ok' }],
  };
  const ops: PricingOp[] = [{ type: 'markup_pct', scope: { kind: 'all_product' }, pct: 20 }];
  const version = { number: 3, snapshot, ops, totals: price(snapshot, ops) };
  const line = { status: 'ok' as const, source_document_id: 'd' };
  const doc = { id: 'd', name: 'q.pdf', status: 'parsed', kind: 'quote', check_result: null };

  it('passes a clean proposal', () => expect(sendIssues(version, snapshot, [doc], [line])).toEqual([]));
  it('names a cost changed since the version, a missing line and a file problem', () => {
    const live = { ...snapshot, lines: [{ ...snapshot.lines[0]!, netExtCents: 12000 }] };
    expect(sendIssues(version, live, [doc], [line])).toEqual(["Changes since version 3 aren't applied yet. Apply a price in the chat to save them."]);
    expect(sendIssues(version, { ...snapshot, lines: [] }, [], [])).toEqual(['No lines yet. Drop the manufacturer quote in the chat.']);
    expect(sendIssues(version, snapshot, [{ ...doc, status: 'failed' }], [{ ...line, status: 'needs_review' }])).toHaveLength(2);
  });
});

describe('earlierEmail', () => {
  const now = new Date('2026-12-06T12:00:00Z');
  const row = (secondsAgo: number, email_sent: boolean, custom_body: string | null = null) => ({ created_at: new Date(now.getTime() - secondsAgo * 1000).toISOString(), event_data: { email_sent, custom_body } });
  it('counts a double click as sent, and a retry as a new email', () => {
    expect(earlierEmail(row(3, true), null, now)).toBe('sent');
    expect(earlierEmail(row(3, true, 'Hi'), 'Hi', now)).toBe('sent');
    expect(earlierEmail(row(3, false), null, now)).toBe('send');
    expect(earlierEmail(row(61, true), null, now)).toBe('send');
  });
  it('waits while the first click may still be sending', () => expect(earlierEmail(null, null, now)).toBe('wait'));
  it('sends a changed message, however soon', () => {
    for (const [before, after] of [[null, 'Hi'], ['Hi', null], ['Hi', 'Hi there']] as const) expect(earlierEmail(row(3, true, before), after, now)).toBe('send');
  });
});

describe('sendSigningEmail', () => {
  afterEach(() => vi.unstubAllGlobals());
  const send = async (over: object) => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    await sendSigningEmail({ resendApiKey: 'k', to: 'a@b.co', clientName: 'Jane', proposalNumber: 'P-1', projectName: 'A & B', organizationName: 'Walls', signingUrl: 'https://x/sign/1', ...over });
    return JSON.parse(fetch.mock.calls[0]![1].body as string) as { subject: string; html: string; to: string[] };
  };
  it('keeps the legacy subject and escapes the message', async () => {
    const mail = await send({ customBody: '<img src=x onerror=alert(1)>\nThanks' });
    expect(mail.subject).toBe('Please sign: P-1 - A &amp; B');
    expect(mail.html).not.toContain('<img');
    expect(mail.html).toContain('&lt;img src=x');
  });
  it('writes a plain one-line subject when given one', async () => {
    expect((await send({ subject: 'Please sign: P-1 -\r\nBcc: A & B' })).subject).toBe('Please sign: P-1 - Bcc: A & B');
  });
  it('throws when the email service refuses', async () => {
    vi.stubGlobal('fetch', async () => new Response('no', { status: 422 }));
    await expect(sendSigningEmail({ resendApiKey: 'k', to: 'a@b.co', clientName: '', proposalNumber: '', projectName: '', organizationName: '', signingUrl: '' })).rejects.toThrow('Failed to send signing email');
  });
});
