import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

const { written, io } = vi.hoisted(() => ({ written: vi.fn(), io: { see: (() => {}) as (visible: boolean) => void } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/auth', () => ({ useUser: () => ({ id: 'me' }) }));
vi.mock('@/services/sendQuoteService', () => ({ fetchWrittenId: written }));
import { OpenedWatch } from '@/components/features/bids/OpenedWatch';
import { forgetInMemory, markOpened, wasOpened } from '@/components/features/bids/documentOpened';

const doc = (renderId: string, writtenId: string, variationId = 'A') => ({ renderId, writtenId, variationId });
const store = new Map<string, string>();
const working = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
const useStorage = (s: object) => Object.defineProperty(window, 'localStorage', { value: s, writable: true, configurable: true });

beforeEach(() => {
  store.clear(); forgetInMemory(); useStorage(working);
  written.mockReset().mockImplementation((id: string) => Promise.resolve(`written-${id}`));
});

describe('what counts as opened', () => {
  it('nothing, until it is opened', () => expect(wasOpened('me', doc('r1', 'w1'))).toBe(false));

  it('survives a reload', () => {
    markOpened('me', 'A', 'r1', 'w1');
    forgetInMemory();
    expect(wasOpened('me', doc('r1', 'w1'))).toBe(true);
  });

  it('a free refresh keeps it; a new text from the AI does not', () => {
    markOpened('me', 'A', 'r1', 'w1');
    expect(wasOpened('me', doc('r2', 'w1'))).toBe(true);
    expect(wasOpened('me', doc('r3', 'r3'))).toBe(false);
  });

  it('is kept per variation and per person', () => {
    markOpened('me', 'A', 'r1', 'w1');
    expect(wasOpened('me', doc('r9', 'w9', 'B'))).toBe(false);
    expect(wasOpened('you', doc('r1', 'w1'))).toBe(false);
  });

  it('works within the page when storage throws, and asks again after a reload', () => {
    useStorage(broken);
    markOpened('me', 'A', 'r1', 'w1');
    expect(wasOpened('me', doc('r2', 'w1'))).toBe(true);
    forgetInMemory();
    expect(wasOpened('me', doc('r1', 'w1'))).toBe(false);
  });
});

describe('OpenedWatch', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: (e: { isIntersecting: boolean }[]) => void) { io.see = v => act(() => cb([{ isIntersecting: v }])); }
      observe() {} disconnect() {}
    });
  });
  const view = (over = {}) => {
    const p = { variationId: 'A', renderId: 'r1', html: '<p>one</p>', active: true, ...over };
    return <OpenedWatch variationId={p.variationId} renderId={p.renderId} html={p.html} active={p.active}><iframe title="doc" srcDoc={p.html} /></OpenedWatch>;
  };
  const load = async () => { fireEvent.load(screen.getByTitle('doc')); await act(async () => {}); };
  const opened = (renderId = 'r1', variationId = 'A') => wasOpened('me', doc(renderId, `written-${renderId}`, variationId));

  it('needs the document loaded, on screen and in the tab showing', async () => {
    const { rerender } = render(view({ active: false }));
    await load(); io.see(true);
    expect(opened()).toBe(false);
    io.see(false); rerender(view());
    expect(opened()).toBe(false);
    io.see(true);
    await act(async () => {});
    expect(opened()).toBe(true);
    expect([...store.values()]).toEqual(['written-r1']);
  });

  it('does not count while still loading', async () => {
    render(view());
    io.see(true);
    expect(opened()).toBe(false);
    await load();
    expect(opened()).toBe(true);
  });

  it('a text written while it is not showing has to be opened', async () => {
    const { rerender } = render(view());
    io.see(true); await load();
    rerender(view({ active: false, renderId: 'r2', html: '<p>two</p>' })); await load();
    expect(opened('r2')).toBe(false);
    rerender(view({ renderId: 'r2', html: '<p>two</p>' })); await act(async () => {});
    expect(opened('r2')).toBe(true);
  });

  it("another variation's document counts only once it has loaded itself", async () => {
    const { rerender } = render(view());
    io.see(true); await load();
    rerender(view({ variationId: 'B', renderId: 'b1', html: '<p>b</p>' })); await act(async () => {});
    expect(opened('b1', 'B')).toBe(false);
    await load();
    expect(opened('b1', 'B')).toBe(true);
  });

  it('is remembered in the page even if looking up the AI text fails', async () => {
    written.mockRejectedValue(new Error('offline'));
    render(view());
    io.see(true); await load();
    expect(opened()).toBe(true);
    expect(store.size).toBe(0);
  });

  it('does not count in a background browser tab', async () => {
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    render(view());
    io.see(true); await load();
    expect(opened()).toBe(false);
    hidden.mockReturnValue('visible');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await act(async () => {});
    expect(opened()).toBe(true);
  });
});
