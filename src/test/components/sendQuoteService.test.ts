import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { invoke, requestDocument, single, maybeSingle, query, calls, thenable } = vi.hoisted(() => {
  const thenable: { value?: object } = {};
  const calls: unknown[][] = [];
  const single = vi.fn(), maybeSingle = vi.fn();
  // Every filter is recorded and returns the same query.
  const query: unknown = new Proxy({}, { get: (_, name: string) => (name === 'single' ? single : name === 'maybeSingle' ? maybeSingle : name === 'then' ? thenable.value && ((ok: (v: unknown) => void) => ok(thenable.value))
    : (...args: unknown[]) => { calls.push([name, ...args]); return query; }) });
  return { invoke: vi.fn(), requestDocument: vi.fn(), single, maybeSingle, query, calls, thenable };
});
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke }, from: () => query } }));
vi.mock('@/services/proposalDocumentService', () => ({
  requestDocument, EngineError: class extends Error { constructor(m: string, readonly status?: number) { super(m); } },
}));
import { cancelLink, fetchWrittenId, SEND_TIMEOUT_MS, linkStatus, olderOffers, prepareDocument, sendQuote, type SendInput, type SentLink } from '@/services/sendQuoteService';

const now = new Date('2026-12-07T12:00:00Z');
const link = (over: Partial<SentLink> = {}): SentLink => ({
  id: 'a', access_token: 't', client_name: 'Jane', client_email: 'jane@example.test', client_company: null, status: 'Pending',
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', first_viewed_at: null, signed_at: null, expires_at: '2027-01-01T00:00:00Z',
  proposal_version_id: 'v1', variation_id: 'x', total_cents: 100, documentNumber: '1001', signedPdfPath: null, emailed: true, ...over,
});

describe('olderOffers', () => {
  it('finds links that can still be signed on another version than the current one', () => {
    const old = link(), viewed = link({ id: 'b', status: 'Viewed' });
    const not = [link({ proposal_version_id: 'v2' }), link({ status: 'Revoked' }), link({ status: 'Signed' }), link({ expires_at: '2026-12-06T00:00:00Z' })];
    expect(olderOffers([old, viewed, ...not], 'Submitted', 'v2', now)).toEqual([old, viewed]);
    for (const status of ['Draft', 'Won', 'Rejected']) expect(olderOffers([old], status, 'v2', now)).toEqual([]);
    expect(olderOffers(undefined, 'Submitted', 'v2', now)).toEqual([]);
  });
});

describe('linkStatus', () => {
  const of = (l: SentLink, all: SentLink[] = [l], proposal = 'Submitted') => linkStatus(l, all, proposal, now);

  it('reads the stored, capitalized statuses', () => {
    expect(of(link())).toBe('Sent');
    expect(of(link({ status: 'Viewed' }))).toBe('Viewed');
    expect(of(link({ status: 'Signed' }), undefined, 'Won')).toBe('Signed');
    expect(of(link({ status: 'Expired' }))).toBe('Expired');
  });

  it('is paused, not closed, while the proposal is on hold', () => {
    expect(of(link(), undefined, 'On-Hold')).toBe('Paused');
    expect(of(link({ status: 'Signed' }), undefined, 'On-Hold')).toBe('Signed');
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

  it("is closed, not cancelled, when another customer's signature ended it", () => {
    const signed = link({ id: 'b', client_email: 'sam@example.test', status: 'Signed', signed_at: '2026-12-05T00:00:00.5+00:00' });
    const ended = link({ status: 'Revoked', updated_at: '2026-12-05T00:00:00.5+00:00' });
    expect(of(ended, [signed, ended], 'Won')).toBe('Closed');
    const before = link({ status: 'Revoked', updated_at: '2026-12-04T00:00:00+00:00' });
    expect(of(before, [signed, before], 'Won')).toBe('Cancelled');
    const reopened = link({ status: 'Revoked', updated_at: '2026-12-06T00:00:00+00:00' }); // sent and cancelled after the win was undone
    expect(of(reopened, [signed, reopened], 'Submitted')).toBe('Cancelled');
    expect(of(ended, [ended], 'Won')).toBe('Cancelled'); // marked Won by hand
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

  const unsure = /couldn't confirm whether this was sent/;
  it.each([
    ['a gateway timeout', answer(504, { msg: 'upstream timed out' })],
    ['a killed worker', answer(546, { code: 'WORKER_LIMIT', message: 'Worker exceeded limits' })],
    ['an HTML error page', { data: null, error: { context: new Response('<html>', { status: 502 }) } }],
    ['a dropped connection', { data: null, error: { context: new TypeError('Failed to fetch') } }],
    ['an answer cut short', { data: null, error: null }],
  ])('claims nothing after %s', async (_, reply) => {
    invoke.mockResolvedValue(reply);
    await expect(sendQuote(input)).rejects.toThrow(unsure);
  });

  describe('with no answer at all', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });
    it("stops waiting only after the server's slowest send, and drops the request", async () => {
      invoke.mockReturnValue(new Promise(() => {}));
      const done = vi.fn();
      sendQuote(input).catch(done);
      await vi.advanceTimersByTimeAsync(150_000);
      expect(done).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS - 150_000);
      expect(done.mock.calls[0]![0].message).toMatch(unsure);
      expect(invoke.mock.calls[0]![1].signal.aborted).toBe(true);
    });
  });
});

describe('cancelLink', () => {
  // The update ends in .select('id'), which is awaited.
  const result = (value: object) => { thenable.value = value; calls.length = 0; };
  afterEach(() => { thenable.value = undefined; });
  it('only touches a link that is still open', async () => {
    result({ data: [{ id: 'l1' }], error: null });
    await cancelLink('l1');
    expect(calls).toEqual([['update', { status: 'Revoked' }], ['eq', 'id', 'l1'], ['in', 'status', ['Pending', 'Viewed']], ['select', 'id']]);
  });
  it('says so when the link was signed or replaced first', async () => {
    result({ data: [], error: null });
    await expect(cancelLink('l1')).rejects.toThrow(/already signed, replaced or cancelled/);
  });
  it('says so when the database refuses', async () => {
    result({ data: null, error: { message: 'x' } });
    await expect(cancelLink('l1')).rejects.toThrow(/couldn't confirm the link was cancelled/);
  });
});

describe('prepareDocument', () => {
  const reply = { renderId: 'r1', variationId: 'x', proposalVersionId: 'v1', html: '<p/>', version: 1, source: 'refill', current: true };
  beforeEach(() => {
    requestDocument.mockReset();
    single.mockReset().mockResolvedValue({ data: { id: 'r1', source: 'draft', number: '1001.2', total: '$10.00', depositPct: '40', deposit: '$4.00', validityDays: '45' }, error: null });
  });

  it('takes the total, deposit and validity from the saved document', async () => {
    requestDocument.mockResolvedValue(reply);
    expect((await prepareDocument('p', 'x')).ready).toMatchObject({ renderId: 'r1', versionId: 'v1', number: '1001.2', total: '$10.00', deposit: '40% ($4.00)', validityDays: 45, writtenId: 'r1' });
  });

  it('leaves out a deposit of nothing and an unset validity', async () => {
    requestDocument.mockResolvedValue(reply);
    single.mockResolvedValue({ data: { id: 'r1', source: 'draft', number: '1001', total: '$10.00', depositPct: '0', deposit: '$0.00', validityDays: '' }, error: null });
    expect((await prepareDocument('p', 'x')).ready).toMatchObject({ deposit: null, validityDays: null });
  });

  it('names the customer only where the document prints one', async () => {
    requestDocument.mockResolvedValue(reply);
    const customer = async (template_html: string, locked = {}) => {
      single.mockResolvedValue({ data: { id: 'r1', source: 'draft', template_html, locked, clientName: 'Jane', clientCompany: 'Hartwell' }, error: null });
      return (await prepareDocument('p', 'x')).ready.madeOutTo;
    };
    expect(await customer('<p>Hi</p><p data-if="info.clientName">there</p>')).toEqual({});
    expect(await customer('<p>For {{info.clientCompany}}</p>')).toEqual({ company: 'Hartwell' });
    expect(await customer('<p>{{block:terms}}</p>', { terms: '<p>{{info.clientName}} agrees</p>' })).toEqual({ name: 'Jane' });
  });

  it('asks once more when a newer price landed, then gives up', async () => {
    requestDocument.mockResolvedValueOnce({ ...reply, current: false, source: 'draft', note: 'Kept.' }).mockResolvedValueOnce({ ...reply, renderId: 'r2' });
    expect((await prepareDocument('p', 'x')).ready).toMatchObject({ renderId: 'r2', note: 'Kept.' });
    requestDocument.mockReset().mockResolvedValue({ ...reply, current: false });
    await expect(prepareDocument('p', 'x')).rejects.toThrow(/newer price/);
    expect(requestDocument).toHaveBeenCalledTimes(2);
  });
});

describe('fetchWrittenId', () => {
  beforeEach(() => { calls.length = 0; single.mockReset(); maybeSingle.mockReset(); });
  const render = (source: string) => single.mockResolvedValue({ data: { id: 'r5', proposal_id: 'p', variation_id: 'x', version: 5, source }, error: null });

  it.each(['draft', 'patch'])('is the document itself when the AI wrote it (%s)', async source => {
    render(source);
    expect(await fetchWrittenId('r5')).toBe('r5');
    expect(maybeSingle).not.toHaveBeenCalled();
  });

  it("looks past code's own refreshes, within the variation and never ahead", async () => {
    render('refill');
    maybeSingle.mockResolvedValue({ data: { id: 'r2' }, error: null });
    expect(await fetchWrittenId('r5')).toBe('r2');
    for (const c of [['eq', 'proposal_id', 'p'], ['eq', 'variation_id', 'x'], ['neq', 'source', 'refill'], ['lt', 'version', 5], ['order', 'version', { ascending: false }]]) expect(calls).toContainEqual(c);
  });
});
