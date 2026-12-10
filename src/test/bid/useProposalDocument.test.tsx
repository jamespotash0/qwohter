import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLayoutEffect, type ReactNode } from 'react';

const m = vi.hoisted(() => ({ request: vi.fn(), saved: vi.fn(), signed: vi.fn(), style: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/services/proposalDocumentService', () => ({
  EngineError: class extends Error { constructor(msg: string, readonly status?: number) { super(msg); } },
  requestDocument: m.request, fetchSavedDocument: m.saved, fetchSigned: m.signed, fetchStyleSaved: m.style,
}));
import { useProposalDocument, writeDocument } from '@/hooks/queries/useProposalDocument';
import { docState } from '@/components/features/bids/documentState';
import { autoTried, holdSlot, slotFor } from '@/services/documentSlot';

const reply = (variationId: string, over = {}) => ({ renderId: `r-${variationId}`, variationId, proposalVersionId: 'v1', html: `<p>${variationId}</p>`, version: 1, source: 'draft', current: true, ...over });
/** A request the test finishes by hand. */
const pending = () => {
  const calls: { args: { variationId: string; instruction?: string }; ok: (r: unknown) => void; fail: (e: unknown) => void }[] = [];
  m.request.mockImplementation((args) => new Promise((ok, fail) => { calls.push({ args, ok, fail }); }));
  open.push(calls);
  return calls;
};
const open: { fail: (e: unknown) => void }[][] = [];
const base = { proposalId: 'p1', orgId: 'o1', status: 'Draft', priced: true, versionId: 'v1', active: true };
let qc: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
const mount = (variationId: string, over = {}) => renderHook((p: { variationId: string }) => useProposalDocument({ ...base, ...over, variationId: p.variationId }), { wrapper, initialProps: { variationId } });

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  autoTried.clear();
  m.request.mockReset(); m.saved.mockReset().mockResolvedValue(null); m.signed.mockReset().mockResolvedValue(null); m.style.mockReset().mockResolvedValue(true);
});
afterEach(async () => {
  // A request the test left hanging would hold its proposal's slot for the next test.
  for (const calls of open.splice(0)) calls.forEach(c => c.fail(new Error('test over')));
  await act(async () => { await new Promise(r => setTimeout(r, 20)); });
  expect(slotFor('p1') ?? slotFor('p2')).toBeUndefined();
});
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });

describe('one engine request per proposal', () => {
  it("quote B, behind, does not start while A's draft runs; it starts when A finishes and B is still showing", async () => {
    const calls = pending();
    const hook = mount('A');
    await waitFor(() => expect(calls).toHaveLength(1));
    hook.rerender({ variationId: 'B' });
    await settle();
    expect(calls).toHaveLength(1);
    expect(autoTried.has('B:v1')).toBe(false);
    await act(async () => { calls[0]!.ok(reply('A')); });
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]!.args.variationId).toBe('B');
    await act(async () => { calls[1]!.ok(reply('B')); });
    await waitFor(() => expect(hook.result.current.saved?.variationId).toBe('B'));
    hook.rerender({ variationId: 'A' });
    expect(hook.result.current.saved?.html).toBe('<p>A</p>');
    expect(m.request).toHaveBeenCalledTimes(2);
  });

  it("B is not started if the dealer went back to A before A's request finished", async () => {
    const calls = pending();
    const hook = mount('A');
    await waitFor(() => expect(calls).toHaveLength(1));
    hook.rerender({ variationId: 'B' });
    hook.rerender({ variationId: 'A' });
    await act(async () => { calls[0]!.ok(reply('A')); });
    await settle();
    expect(m.request).toHaveBeenCalledTimes(1);
  });

  it('leaving mid-draft and coming back makes no second call, and the finished document appears', async () => {
    const calls = pending();
    const first = mount('A');
    await waitFor(() => expect(calls).toHaveLength(1));
    first.unmount();
    const again = mount('A');
    await settle();
    expect(calls).toHaveLength(1);
    expect(again.result.current.slot?.variationId).toBe('A');
    await act(async () => { calls[0]!.ok(reply('A')); });
    await waitFor(() => expect(again.result.current.saved?.html).toBe('<p>A</p>'));
    expect(m.request).toHaveBeenCalledTimes(1);
    expect(slotFor('p1')).toBeUndefined();
  });

  it('a failure frees the slot, shows the error, and does not loop after a remount', async () => {
    const calls = pending();
    const first = mount('A');
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => { calls[0]!.fail(new Error('boom')); });
    await waitFor(() => expect(first.result.current.outcome?.error).toBeTruthy());
    expect(slotFor('p1')).toBeUndefined();
    first.unmount();
    const again = mount('A');
    await settle();
    expect(m.request).toHaveBeenCalledTimes(1);
    expect(again.result.current.outcome?.error).toBeTruthy();
    // Retry is the dealer's to press, and works.
    let result: unknown;
    await act(async () => { const p = again.result.current.run(); await waitFor(() => expect(calls).toHaveLength(2)); calls[1]!.ok(reply('A')); result = await p; });
    expect(result).toBe('ok');
  });

  it('a typed request waits for the one running, then goes out', async () => {
    const calls = pending();
    const hook = mount('A');
    await waitFor(() => expect(calls).toHaveLength(1));
    const typed = hook.result.current.run({ instruction: 'shorter' });
    await settle();
    expect(calls).toHaveLength(1);
    await act(async () => { calls[0]!.ok(reply('A')); });
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]!.args).toMatchObject({ instruction: 'shorter' });
    await act(async () => { calls[1]!.ok(reply('A')); await typed; });
    expect(await typed).toBe('ok');
  });

  it('the refresh after current:false is one more call, inside the same slot', async () => {
    const calls = pending();
    const done = writeDocument(qc, { proposalId: 'p1', variationId: 'A' });
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => { calls[0]!.ok(reply('A', { current: false })); });
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]!.args).toEqual({ proposalId: 'p1', variationId: 'A' });
    expect(slotFor('p1')).toBeDefined();
    await act(async () => { calls[1]!.ok(reply('A', { current: false })); await done; });
    expect(m.request).toHaveBeenCalledTimes(2);
    expect(slotFor('p1')).toBeUndefined();
  });

  it("the Send dialog waits its turn behind the tab's request", async () => {
    const calls = pending();
    mount('A');
    await waitFor(() => expect(calls).toHaveLength(1));
    const order: string[] = [];
    const send = holdSlot('p1', 'A', async () => { order.push('send'); });
    await settle();
    expect(order).toEqual([]);
    await act(async () => { calls[0]!.ok(reply('A')); await send; });
    expect(order).toEqual(['send']);
  });

  it('a proposal is independent of another proposal', async () => {
    const calls = pending();
    mount('A');
    await waitFor(() => expect(calls).toHaveLength(1));
    const other = writeDocument(qc, { proposalId: 'p2', variationId: 'X' });
    await waitFor(() => expect(calls).toHaveLength(2));
    await act(async () => { calls[0]!.ok(reply('A')); calls[1]!.ok(reply('X')); await other; });
  });
});

describe('no stuck "writing" state', () => {
  it('after a failure the outcome is dropped from the cache: a remount shows the error state with Retry, and makes no call', async () => {
    const calls = pending();
    const first = mount('A');
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => { calls[0]!.fail(new Error('boom')); });
    await waitFor(() => expect(first.result.current.outcome?.error).toBeTruthy());
    first.unmount();
    qc.removeQueries({ queryKey: ['bids', 'detail', 'p1', 'document', 'outcome'] });
    const again = mount('A');
    await settle();
    expect(m.request).toHaveBeenCalledTimes(1);
    expect(again.result.current.outcome).toBeUndefined();
    expect(again.result.current.saved).toBeNull();
    expect(again.result.current.tried).toBe(true);
    expect(docState({ priced: true, status: 'Draft', styleSaved: true, saved: again.result.current.saved, running: false, failed: false, tried: again.result.current.tried })).toBe('error');
  });

  it('the slot taken between render and effect is not a tried write; it makes exactly one call once freed', async () => {
    const calls = pending();
    let release!: () => void;
    let taken = false;
    renderHook(() => {
      const r = useProposalDocument({ ...base, variationId: 'A' });
      // After this render, before its effects: the Send dialog takes the slot.
      useLayoutEffect(() => { if (!taken) { taken = true; void holdSlot('p1', 'A', () => new Promise<void>(res => { release = res; })); } }, []);
      return r;
    }, { wrapper });
    await settle();
    expect(m.request).not.toHaveBeenCalled();
    expect(autoTried.has('A:v1')).toBe(false);
    await act(async () => { release(); });
    await waitFor(() => expect(calls).toHaveLength(1));
    await settle();
    expect(m.request).toHaveBeenCalledTimes(1);
  });
});

describe('the signed lookup', () => {
  it('a Won proposal reads the pinned render by id, not the newest', async () => {
    m.signed.mockResolvedValue({ renderId: 'r-old', variationId: 'A', clientName: 'Jane' });
    m.saved.mockImplementation(async (_p, _v, _o, renderId?: string) => ({ renderId: renderId ?? 'r-newest', variationId: 'A', proposalVersionId: 'v1', html: renderId ? '<p>signed</p>' : '<p>newest</p>' }));
    const hook = mount('A', { status: 'Won' });
    await waitFor(() => expect(hook.result.current.saved?.html).toBe('<p>signed</p>'));
    expect(m.saved).toHaveBeenCalledTimes(1);
    expect(m.saved).toHaveBeenCalledWith('p1', 'A', 'o1', 'r-old', undefined);
    expect(m.request).not.toHaveBeenCalled();
  });

  it('another quote picked: no document is read at all', async () => {
    m.signed.mockResolvedValue({ renderId: 'r-old', variationId: 'A', clientName: 'Jane' });
    const hook = mount('B', { status: 'Won' });
    await waitFor(() => expect(hook.result.current.view?.kind).toBe('elsewhere'));
    expect(m.saved).not.toHaveBeenCalled();
    expect(m.request).not.toHaveBeenCalled();
  });

  it('with no signed link the newest is read', async () => {
    m.saved.mockResolvedValue({ renderId: 'r-newest', variationId: 'A', proposalVersionId: 'v1', html: '<p>newest</p>' });
    const hook = mount('A', { status: 'Won' });
    await waitFor(() => expect(hook.result.current.saved?.html).toBe('<p>newest</p>'));
    expect(m.saved).toHaveBeenCalledWith('p1', 'A', 'o1', undefined, 'v1');
  });
});
