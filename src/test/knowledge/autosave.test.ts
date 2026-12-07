import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutosave, type SaveState } from '@/lib/knowledge/autosave';
import { ChangedElsewhere, SaveStopped } from '@/services/knowledgeService';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const setup = (save = vi.fn(async (_d: string, _v: string | undefined) => `v${save.mock.calls.length + 1}`)) => {
  const states: SaveState[] = [];
  const auto = createAutosave<string>({ save, version: 'v1', onState: (s) => states.push(s) });
  return { auto, save, states };
};

describe('autosave', () => {
  it('waits for a pause, then saves the latest once', async () => {
    const { auto, save, states } = setup();
    auto.change('a'); auto.change('ab'); auto.change('abc');
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save.mock.calls).toEqual([['abc', 'v1']]);
    expect(states.map((s) => s.kind)).toEqual(['unsaved', 'saving', 'saved']);
  });

  it('never runs two saves at once, and saves what was typed meanwhile against the new version', async () => {
    let finish!: (v: string) => void;
    const save = vi.fn((_d: string, _v: string | undefined) => new Promise<string>((r) => { finish = r; }));
    const { auto } = setup(save);
    auto.change('first'); await vi.advanceTimersByTimeAsync(1000);
    auto.change('second'); await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
    finish('v2'); await vi.advanceTimersByTimeAsync(1000);
    expect(save.mock.calls[1]).toEqual(['second', 'v2']);
  });

  it('keeps trying after a failure without losing the text', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('v2');
    const { auto, states } = setup(save);
    auto.change('text'); await vi.advanceTimersByTimeAsync(1000);
    expect(states.at(-1)).toEqual({ kind: 'failed', message: 'offline' });
    expect(auto.pending()).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).toHaveBeenLastCalledWith('text', 'v1', 'text');
    expect(states.at(-1)?.kind).toBe('saved');
  });

  it('waits between tries, and says so steadily instead of flickering', async () => {
    const { auto, save, states } = setup(vi.fn().mockRejectedValue(new Error('offline')));
    auto.change('a'); await vi.advanceTimersByTimeAsync(800 + 30_000);
    expect(save.mock.calls.length).toBeLessThanOrEqual(7);
    auto.change('ab'); auto.change('abc'); await vi.advanceTimersByTimeAsync(1000);
    expect(states.slice(2).every((s) => s.kind === 'failed')).toBe(true);
  });

  it("stops at someone else's change until the person decides", async () => {
    const save = vi.fn().mockRejectedValueOnce(new ChangedElsewhere()).mockResolvedValue('v9');
    const { auto, states } = setup(save);
    auto.change('mine'); await vi.advanceTimersByTimeAsync(1000);
    expect(states.at(-1)?.kind).toBe('conflict');
    auto.change('mine, more'); await vi.advanceTimersByTimeAsync(60_000);
    expect(save).toHaveBeenCalledTimes(1);
    await auto.overwrite();
    expect(save).toHaveBeenLastCalledWith('mine, more', undefined);
    expect(states.at(-1)?.kind).toBe('saved');
  });

  it('stops when the article is gone', async () => {
    const { auto, save, states } = setup(vi.fn().mockRejectedValue(new SaveStopped('gone')));
    auto.change('a'); await vi.advanceTimersByTimeAsync(60_000);
    auto.change('b'); await vi.advanceTimersByTimeAsync(60_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(states.at(-1)).toEqual({ kind: 'stopped', message: 'gone' });
  });

  it('saves at once when leaving', async () => {
    const { auto, save } = setup();
    auto.change('last words');
    await auto.flush();
    expect(save).toHaveBeenCalledWith('last words', 'v1');
    await auto.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });
});
