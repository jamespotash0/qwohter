import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const { prepare } = vi.hoisted(() => ({ prepare: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/services/sendQuoteService', () => ({ prepareDocument: prepare }));
import { useSendDocument } from '@/hooks/queries/useSentLinks';
import { docKeys } from '@/hooks/queries/useProposalDocument';
import { holdSlot, slotFor } from '@/services/documentSlot';

let qc: QueryClient;
let finishDraft: () => void;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
const open = (variationId = 'A') => renderHook(
  (p: { variationId: string; opened: number | null }) => useSendDocument('p1', p.variationId, p.opened), { wrapper, initialProps: { variationId, opened: 1 as number | null } }
);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });

describe('useSendDocument behind a running draft', () => {
  beforeEach(() => {
    // The app's defaults retry; a paid call must not.
    qc = new QueryClient({ defaultOptions: { queries: { retry: 2, retryDelay: 1 } } });
    prepare.mockReset().mockImplementation((_p: string, variationId: string) => Promise.resolve({ ready: { renderId: `r-${variationId}`, variationId }, saved: { renderId: `r-${variationId}`, variationId } }));
    void holdSlot('p1', 'A', () => new Promise<void>(r => { finishDraft = r; }));
  });
  afterEach(async () => { finishDraft(); await settle(); expect(slotFor('p1')).toBeUndefined(); });

  it('makes no call until the draft finishes, then asks once', async () => {
    const { result } = open();
    await settle();
    expect(prepare).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ waiting: true, isFetching: true, data: undefined });
    finishDraft();
    await waitFor(() => expect(result.current.data?.renderId).toBe('r-A'));
    expect(result.current.waiting).toBe(false);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(qc.getQueryData(docKeys.saved('p1', 'A'))).toMatchObject({ renderId: 'r-A' });
  });

  it('never asks when the dialog was closed while waiting', async () => {
    const { rerender } = open();
    await settle();
    rerender({ variationId: 'A', opened: null });
    finishDraft();
    await settle();
    expect(prepare).not.toHaveBeenCalled();
  });

  it('only prepares the variation picked last', async () => {
    const { result, rerender } = open('A');
    await settle();
    rerender({ variationId: 'B', opened: 1 });
    finishDraft();
    await waitFor(() => expect(result.current.data?.variationId).toBe('B'));
    expect(prepare.mock.calls).toEqual([['p1', 'B']]);
  });

  it('shows a failure instead of repeating it', async () => {
    prepare.mockRejectedValue(new Error('no'));
    finishDraft();
    const { result } = open();
    await waitFor(() => expect(result.current.error).toBeTruthy());
    await settle();
    expect(prepare).toHaveBeenCalledTimes(1);
  });
});
