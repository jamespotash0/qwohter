// Sending from the real workspace page, dialog and hooks; only the panels around them and the network are stand-ins.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';

const { Nil, panel, invoke, prepare, toastError, state } = vi.hoisted(() => ({
  panel: vi.fn((_: { active: boolean }) => null),
  Nil: () => null, invoke: vi.fn(), prepare: vi.fn(), toastError: vi.fn(), state: { links: [] as unknown[] },
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));
vi.mock('@/auth', () => ({ useUser: () => ({ id: 'me' }) }));
vi.mock('@/components/ui/sonner', () => ({ toast: { error: toastError } }));
vi.mock('@/lib/realtimeSubscriptions', () => ({ useRealtimeSubscription: () => {} }));
vi.mock('@/components/features/bids/ChatPanel', async () => {
  const { useSendChat } = await import('@/hooks/queries/useBids');
  return { ChatPanel: ({ bid, sendIssues }: { bid: { id: string }; sendIssues: string[] | null }) => {
    const chat = useSendChat(bid.id);
    return <div><button onClick={() => chat.mutate({ text: 'hi' })}>ask the chat</button>{sendIssues?.map(i => <p key={i}>issue: {i}</p>)}</div>;
  } };
});
vi.mock('@/components/features/bids/PreviewPanel', () => ({ PreviewPanel: panel }));
vi.mock('@/components/features/bids/VersionMenu', () => ({ VersionMenu: Nil }));
vi.mock('@/services/contactsService', () => ({
  contactsService: { getContactById: (id: string) => Promise.resolve({ full_name: `Contact ${id}`, emails: [`${id}@example.test`], company_name: id }) },
}));
vi.mock('@/services/sendQuoteService', async original => ({ ...(await original<object>()), prepareDocument: prepare, fetchSentLinks: () => Promise.resolve(state.links) }));
import BidWorkspace from '@/pages/BidWorkspace';
import { markOpened } from '@/components/features/bids/documentOpened';
import { bidKeys } from '@/hooks/queries/useBids';
import { price } from '@shared/bid/pricing.ts';
import { snapshotFrom } from '@shared/bid/snapshot.ts';
import { CANCELLED } from '@shared/signing/settle.ts';
import { CHANGED } from '@shared/signing/send.ts';

const u = (n: number) => `00000000-0000-4000-8000-0000000000${n}`;
const A = 10, B = 20;
const detail = (n: number, extra: object[] = []) => {
  const lines = [{
    id: u(n + 1), variation_id: u(n + 2), manufacturer: 'M', part_number: 'P', description: 'Wall', options: [], tag: null, product_type: null, spec_section: null, quantity: 1, unit: 'EA',
    net_unit_cents: 1000, net_ext_cents: 1000, category: 'product', status: 'ok', removed_at: null, created_at: '2026', line_no: 1, source_document_id: null,
  }];
  const variations = [{ id: u(n + 2), name: 'Base', sort: 0, status: 'active' }, ...extra] as { id: string; name: string; sort: number }[];
  const snapshot = snapshotFrom(variations, lines);
  return {
    bid: { id: u(n), organization_id: 'o', proposal_number: `N${n}`, project_name: `Project ${n}`, contact_id: `c${n}`, status: 'Draft', current_version_id: u(n + 3), client_name: null, client_company: null },
    variations, lines, documents: [], messages: [], wording: [], fileNames: {}, versions: [{ id: u(n + 3), number: 1, snapshot, ops: [], totals: price(snapshot, []) }],
  };
};
let qc: QueryClient;
const Jump = () => {
  const go = useNavigate();
  return (
    <>
      <button onClick={() => go(`/bids/${u(B)}`)}>jump</button>
      <button onClick={() => go(`/bids/${u(A)}?variation=${u(19)}`)}>to the other variation</button>
      <button onClick={() => go(`/bids/${u(A)}?variation=${u(A + 2)}`)}>back to the first</button>
    </>
  );
};
function setup(extra: object[] = [], search = '') {
  // The app's own defaults retry mutations once.
  qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false }, mutations: { retry: 1 } } });
  qc.setQueryData(bidKeys.detail(u(A)), detail(A, extra));
  qc.setQueryData(bidKeys.detail(u(B)), detail(B));
  return render(
    <QueryClientProvider client={qc}><MemoryRouter initialEntries={[`/bids/${u(A)}${search}`]}><Jump /><Routes><Route path="/bids/:bidId" element={<BidWorkspace />} /></Routes></MemoryRouter></QueryClientProvider>
  );
}
const sendButton = () => screen.getByRole('button', { name: /^Send to|^Sending/ });
const openSend = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Send proposal' }));
  await waitFor(() => expect(sendButton()).toBeEnabled());
};
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const sent = { data: { tokenId: 't', signingUrl: 'http://x/sign/1', emailSent: true, emailError: null, resent: false }, error: null };
const refused = (error: string) => ({ data: null, error: { context: new Response(JSON.stringify({ error }), { status: 409 }) } });
const sends = () => invoke.mock.calls.filter(c => c[0] === 'send-quote');
const pause = (ms = 50) => act(async () => { await new Promise(r => setTimeout(r, ms)); });

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  invoke.mockReset().mockResolvedValue(sent); toastError.mockReset(); state.links = [];
  prepare.mockReset().mockImplementation((p: string, v: string) => {
    const n = p === u(A) ? A : B;
    return Promise.resolve({ ready: { renderId: u(n + 4), writtenId: u(n + 4), variationId: v, versionId: u(n + 3), number: `N${n}`, total: '$10.00', deposit: null, validityDays: 30, madeOutTo: {} }, saved: { variationId: v } });
  });
  for (const n of [A, B]) markOpened('me', u(n + 2), u(n + 4), u(n + 4));
});
afterEach(() => { act(() => onlineManager.setOnline(true)); });

describe('sending from the workspace', () => {
  it("never carries one proposal's customer, or its issues, to another", async () => {
    setup(); await openSend();
    type('Email', 'customer-of-a@example.test'); type('Customer name', 'Customer Of A'); type(/^Message/, 'For A only'); type(/^Days/, '7');
    fireEvent.click(screen.getByRole('button', { name: 'Look It Over' }));
    fireEvent.click(screen.getByText('jump'));
    expect(screen.getByRole('heading', { name: `Project ${B}` })).toBeTruthy();
    await openSend();
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveValue('c20@example.test'));
    fireEvent.click(sendButton());
    await screen.findByText('Proposal Sent');
    expect(sends()).toHaveLength(1);
    expect(sends()[0]![1].body).toMatchObject({ proposalId: u(B), client: { name: 'Contact c20', email: 'c20@example.test', company: 'c20' }, message: null, expiresInDays: 30 });
  });

  it('a chat answer still in flight lands on the proposal it was asked on', async () => {
    let answer!: (v: unknown) => void;
    setup();
    await pause();
    invoke.mockReturnValueOnce(new Promise(r => { answer = r; }));
    fireEvent.click(screen.getByText('ask the chat'));
    await pause();
    fireEvent.click(screen.getByText('jump'));
    await pause();
    answer({ data: { message: {} }, error: null });
    await waitFor(() => expect(qc.getQueryState(bidKeys.detail(u(A)))?.isInvalidated).toBe(true));
    expect(qc.getQueryState(bidKeys.detail(u(B)))?.isInvalidated).toBe(false);
    expect(invoke.mock.calls[0]![1].body).toMatchObject({ bidId: u(A) });
  });

  it('keeps what was typed after Look It Over, also when sending a link again', async () => {
    state.links = [{ id: 'l1', access_token: 't', client_name: 'Sam', client_email: 'sam@example.test', client_company: null, status: 'Revoked', created_at: '2026-12-01T00:00:00Z', expires_at: null, variation_id: u(A + 2), proposal_version_id: u(A + 3), total_cents: 1000 }];
    setup();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Status: Draft' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sent links' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Send Again' }));
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveValue('sam@example.test'));
    type(/^Message/, 'Second try'); type(/^Days/, '9'); type('Customer name', 'Samuel');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Look It Over' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Look It Over' }));
    await openSend();
    expect(screen.getByLabelText('Email')).toHaveValue('sam@example.test');
    expect(screen.getByLabelText('Customer name')).toHaveValue('Samuel');
    expect(screen.getByLabelText(/^Message/)).toHaveValue('Second try');
    expect(screen.getByLabelText(/^Days/)).toHaveValue(9);
  });

  it.each(['price', 'variation'])("forgets a sent link's customer when the %s changes after Look It Over", async what => {
    state.links = [{ id: 'l1', access_token: 't', client_name: 'Sam', client_email: 'sam@example.test', client_company: null, status: 'Revoked', created_at: '2026-12-01T00:00:00Z', expires_at: null, variation_id: u(A + 2), proposal_version_id: u(A + 3), total_cents: 1000 }];
    setup([{ id: u(19), name: 'Upgrade', sort: 1, status: 'active' }]);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Status: Draft' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sent links' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Send Again' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Look It Over' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Look It Over' }));
    if (what === 'price') {
      const d = qc.getQueryData(bidKeys.detail(u(A))) as ReturnType<typeof detail>;
      act(() => { qc.setQueryData(bidKeys.detail(u(A)), { ...d, bid: { ...d.bid, current_version_id: u(18) }, versions: [...d.versions, { ...d.versions[0]!, id: u(18), number: 2 }] }); });
    } else {
      fireEvent.click(screen.getByText('to the other variation'));
      fireEvent.click(screen.getByText('back to the first'));
    }
    await pause();
    await openSend();
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveValue('c10@example.test'));
  });

  it('the preview is not active behind the Send dialog, so it is not marked as opened', async () => {
    const active = () => panel.mock.lastCall![0].active;
    setup();
    expect(active()).toBe(true);
    await openSend();
    expect(active()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Look It Over' }));
    await waitFor(() => expect(active()).toBe(true));
  });

  it('a double click makes one request', async () => {
    setup(); await openSend();
    const button = sendButton();
    act(() => { button.click(); button.click(); });
    await screen.findByText('Proposal Sent');
    expect(sends()).toHaveLength(1);
  });

  it('offline, it says so at once and never goes out later by itself', async () => {
    setup(); await openSend();
    act(() => onlineManager.setOnline(false));
    invoke.mockResolvedValue({ data: null, error: { context: new TypeError('Failed to fetch') } });
    fireEvent.click(sendButton());
    expect(await screen.findByText(/couldn't confirm whether this was sent/)).toBeTruthy();
    expect(sends()).toHaveLength(1);
    act(() => onlineManager.setOnline(true));
    await pause();
    expect(sends()).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it.each([CHANGED, `${CANCELLED} ${CHANGED}`])('has to be looked over again on: %s', async message => {
    setup(); await openSend();
    prepare.mockClear();
    invoke.mockResolvedValue(refused(message));
    fireEvent.click(sendButton());
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Send to/ })).toBeNull();
    await waitFor(() => expect(prepare).toHaveBeenCalledTimes(1));
  });

  it('refuses a variation without a price instead of sending another', async () => {
    const extra = { id: u(19), name: 'Upgrade', sort: 1, status: 'active' };
    setup([extra], `?variation=${u(19)}`);
    fireEvent.click(screen.getByRole('button', { name: 'Send proposal' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/N10\.2 Upgrade/));
    expect(screen.getByText(/issue: .*Upgrade/)).toBeTruthy();
  });

  it('warns when a customer can still sign an older version', async () => {
    state.links = [{ id: 'l1', access_token: 't', client_name: 'Sam', client_email: 'sam@example.test', client_company: null, status: 'Pending', created_at: '2026-12-01T00:00:00Z', expires_at: '2099-01-01T00:00:00Z', variation_id: u(A + 2), proposal_version_id: 'old', total_cents: 1000 }];
    setup();
    expect(screen.queryByText(/can still sign/)).toBeNull();
    const d = qc.getQueryData(bidKeys.detail(u(A))) as ReturnType<typeof detail>;
    act(() => { qc.setQueryData(bidKeys.detail(u(A)), { ...d, bid: { ...d.bid, status: 'Submitted' } }); });
    expect(await screen.findByText(/Sam can still sign the older version.*\(\$10\.00\)\. Send again, or cancel the link in the Submitted menu, under Sent links\./)).toBeTruthy();
  });

  it('counts further older links instead of listing them', async () => {
    state.links = ['Jane', 'Sam'].map((client_name, i) => ({ id: `l${i}`, access_token: 't', client_name, client_email: `${i}@example.test`, client_company: null, status: 'Pending', created_at: '2026-12-01T00:00:00Z', expires_at: null, variation_id: u(A + 2), proposal_version_id: 'old', total_cents: 1000 }));
    setup();
    const d = qc.getQueryData(bidKeys.detail(u(A))) as ReturnType<typeof detail>;
    act(() => { qc.setQueryData(bidKeys.detail(u(A)), { ...d, bid: { ...d.bid, status: 'Submitted' } }); });
    expect(await screen.findByText(/^Jane can still sign .* and 1 more older link is open\. Send again, or cancel the links in the Submitted menu, under Sent links\.$/)).toBeTruthy();
  });
});
