import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';

const m = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: m.invoke } } }));
import { ENGINE_TIMEOUT_MS, EngineError, requestDocument } from '@/services/proposalDocumentService';
import { docKeys, writeDocument } from '@/hooks/queries/useProposalDocument';
import { holdSlot, slotFor } from '@/services/documentSlot';

beforeEach(() => { vi.useFakeTimers(); m.invoke.mockReset(); });
afterEach(() => { vi.useRealTimers(); });

describe('a request that never answers', () => {
  it('is longer than the engine\'s own 140 s deadline (150 s platform cut-off)', () => expect(ENGINE_TIMEOUT_MS).toBeGreaterThan(150_000));

  it('rejects with a 504 after the timeout', async () => {
    m.invoke.mockReturnValue(new Promise(() => {}));
    const done = requestDocument({ proposalId: 'p', variationId: 'v' }).catch(e => e);
    await vi.advanceTimersByTimeAsync(ENGINE_TIMEOUT_MS + 1);
    const e = await done;
    expect(e).toBeInstanceOf(EngineError);
    expect((e as EngineError).status).toBe(504);
  });

  it('frees the slot for a waiter and leaves the usual error to Retry', async () => {
    m.invoke.mockReturnValue(new Promise(() => {}));
    const qc = new QueryClient();
    const write = writeDocument(qc, { proposalId: 'p', variationId: 'v' });
    let waiterRan = false;
    const waiter = holdSlot('p', 'v', async () => { waiterRan = true; });
    await vi.advanceTimersByTimeAsync(ENGINE_TIMEOUT_MS - 1000);
    expect(waiterRan).toBe(false);
    expect(slotFor('p')).toBeDefined();
    await vi.advanceTimersByTimeAsync(2000);
    expect(await write).toBe('failed');
    await waiter;
    expect(waiterRan).toBe(true);
    expect(slotFor('p')).toBeUndefined();
    expect(qc.getQueryData<{ error: { text: string } }>(docKeys.outcome('p', 'v'))?.error.text).toMatch(/took too long/i);
  });
});
