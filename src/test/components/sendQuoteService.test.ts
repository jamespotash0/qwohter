import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invoke, requestDocument, single } = vi.hoisted(() => ({ invoke: vi.fn(), requestDocument: vi.fn(), single: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke }, from: () => ({ select: () => ({ eq: () => ({ single }) }) }) },
}));
vi.mock('@/services/proposalDocumentService', () => ({
  requestDocument, EngineError: class extends Error { constructor(m: string, readonly status?: number) { super(m); } },
}));
import { linkStatus, prepareDocument, sendQuote, type SendInput, type SentLink } from '@/services/sendQuoteService';

const now = new Date('2026-12-07T12:00:00Z');
const link = (over: Partial<SentLink> = {}): SentLink => ({
  id: 'a', access_token: 't', client_name: 'Jane', client_email: 'jane@example.test', client_company: null, status: 'Pending',
  created_at: '2026-12-01T00:00:00Z', first_viewed_at: null, signed_at: null, expires_at: '2027-01-01T00:00:00Z',
  proposal_version_id: 'v1', variation_id: 'x', total_cents: 100, documentNumber: '1001', signedPdfPath: null, emailed: true, ...over,
});

describe('linkStatus', () => {
  const of = (l: SentLink, all: SentLink[] = [l], proposal = 'Submitted') => linkStatus(l, all, proposal, now);

  it('reads the stored, capitalized statuses', () => {
    expect(of(link())).toBe('Sent');
    expect(of(link({ status: 'Viewed' }))).toBe('Viewed');
    expect(of(link({ status: 'Signed' }), undefined, 'Won')).toBe('Signed');
    expect(of(link({ status: 'Expired' }))).toBe('Expired');
  });

  it('is expired once its date passes, whatever the row says', () => {
    expect(of(link({ expires_at: now.toISOString() }))).toBe('Expired');
    expect(of(link({ status: 'Viewed', expires_at: '2026-12-06T00:00:00Z' }))).toBe('Expired');
    expect(of(link({ expires_at: null }))).toBe('Sent');
    expect(of(link({ status: 'Signed', expires_at: '2026-12-06T00:00:00Z' }), undefined, 'Won')).toBe('Signed');
  });

  it('is replaced only by a newer link that takes its place', () => {
    const old = link({ status: 'Revoked' });
    const newer = (over: Partial<SentLink>) => link({ id: 'b', created_at: '2026-12-02T00:00:00Z', ...over });
    expect(of(old)).toBe('Cancelled');
    expect(of(old, [newer({ client_email: 'JANE@example.test' }), old])).toBe('Replaced');
    expect(of(old, [newer({ client_email: 'sam@example.test', proposal_version_id: 'v2' }), old])).toBe('Replaced');
    expect(of(old, [newer({ client_email: 'sam@example.test' }), old])).toBe('Cancelled');
    expect(of(old, [newer({ variation_id: 'y' }), old])).toBe('Cancelled');
    expect(of(old, [old, newer({ created_at: '2026-11-01T00:00:00Z' })])).toBe('Cancelled');
  });

  it('is closed when the proposal no longer takes signatures', () => {
    expect(of(link(), undefined, 'Rejected')).toBe('Closed');
    expect(of(link({ status: 'Viewed' }), undefined, 'Draft')).toBe('Closed');
  });
});

const input = {} as SendInput;
const answer = (status: number, body: unknown) => ({ data: null, error: { message: 'non-2xx', context: new Response(JSON.stringify(body), { status }) } });

describe('sendQuote', () => {
  beforeEach(() => { invoke.mockReset(); });

  it('carries the server message and its list of issues', async () => {
    invoke.mockResolvedValue(answer(409, { error: 'Not sent: 1 to fix first.', issues: ['1 line needs review.'] }));
    await expect(sendQuote(input)).rejects.toMatchObject({ message: 'Not sent: 1 to fix first.', issues: ['1 line needs review.'] });
  });

  it('never shows gateway or library wording', async () => {
    invoke.mockResolvedValue(answer(504, { msg: 'upstream timed out' }));
    await expect(sendQuote(input)).rejects.toThrow("The proposal wasn't sent. Try again.");
    invoke.mockResolvedValue({ data: null, error: { message: 'Failed to send a request to the Edge Function', context: new TypeError('x') } });
    await expect(sendQuote(input)).rejects.toThrow(/couldn't reach the server/i);
  });
});

describe('prepareDocument', () => {
  const reply = { renderId: 'r1', variationId: 'x', proposalVersionId: 'v1', html: '<p/>', version: 1, source: 'refill', current: true };
  beforeEach(() => {
    requestDocument.mockReset();
    single.mockReset().mockResolvedValue({ data: { number: '1001.2', total: '$10.00', depositPct: '40', deposit: '$4.00', validityDays: '45' }, error: null });
  });

  it('takes the total, deposit and validity from the saved document', async () => {
    requestDocument.mockResolvedValue(reply);
    expect((await prepareDocument('p', 'x')).ready).toMatchObject({ renderId: 'r1', versionId: 'v1', number: '1001.2', total: '$10.00', deposit: '40% ($4.00)', validityDays: 45, written: false });
  });

  it('leaves out a deposit of nothing and an unset validity', async () => {
    requestDocument.mockResolvedValue(reply);
    single.mockResolvedValue({ data: { number: '1001', total: '$10.00', depositPct: '0', deposit: '$0.00', validityDays: '' }, error: null });
    expect((await prepareDocument('p', 'x')).ready).toMatchObject({ deposit: null, validityDays: null });
  });

  it('asks once more when a newer price landed, then gives up', async () => {
    requestDocument.mockResolvedValueOnce({ ...reply, current: false, source: 'draft', note: 'Kept.' }).mockResolvedValueOnce({ ...reply, renderId: 'r2' });
    expect((await prepareDocument('p', 'x')).ready).toMatchObject({ renderId: 'r2', written: true, note: 'Kept.' });
    requestDocument.mockReset().mockResolvedValue({ ...reply, current: false });
    await expect(prepareDocument('p', 'x')).rejects.toThrow(/newer price/);
    expect(requestDocument).toHaveBeenCalledTimes(2);
  });
});
