import { describe, expect, it, vi } from 'vitest';
import { runAsk } from '@shared/ask/run.ts';
import type { AskDeps } from '@shared/ask/run.ts';
import { isActionTool, isAppHref } from '@shared/ask/tools.ts';

const usage = { input_tokens: 1000, output_tokens: 100 };
const toolUse = (id: string, name: string, input: unknown) => ({ content: [{ type: 'tool_use' as const, id, name, input }], usage, stop_reason: 'tool_use' });
const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }], usage, stop_reason: 'end_turn' });
const fake = (replies: ReturnType<typeof text>[], runReadTool = vi.fn(async () => [])): AskDeps & { calls: unknown[][] } => {
  const calls: unknown[][] = [];
  let i = 0;
  return { calls, runReadTool, callModel: async (req) => { calls.push(JSON.parse(JSON.stringify(req.messages))); return replies[Math.min(i++, replies.length - 1)]; } };
};

describe('runAsk', () => {
  it('round-trips a read tool and collects links', async () => {
    const run = vi.fn(async () => [{ id: 'b1', name: 'Acme', href: '/bids/b1' }]);
    const deps = fake([toolUse('t1', 'list_bids', { status: 'open' }), text('You have one bid.')], run);
    const turn = await runAsk([], 'what bids?', deps);
    expect(run).toHaveBeenCalledWith('list_bids', { status: 'open' });
    expect(turn.reply).toBe('You have one bid.');
    expect(turn.links).toEqual([{ label: 'Acme', href: '/bids/b1' }]);
    const last = deps.calls[1].at(-1) as { content: { type: string; tool_use_id: string; content: string }[] };
    expect(last.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 't1' });
    expect(JSON.parse(last.content[0].content)[0].id).toBe('b1');
  });

  it('proposes action tools without running them', async () => {
    const run = vi.fn(async () => []);
    const deps = fake([toolUse('t1', 'create_bid', { name: 'X', summary: 'Create bid X' }), text('Ready to confirm.')], run);
    const turn = await runAsk([], 'make a bid X', deps);
    expect(run).not.toHaveBeenCalled();
    expect(turn.actions).toEqual([{ id: 't1', type: 'create_bid', summary: 'Create bid X', params: { name: 'X' } }]);
    expect(isActionTool('create_bid')).toBe(true);
    expect(isActionTool('get_bid')).toBe(false);
  });

  it('stops after 6 rounds', async () => {
    const deps = fake([toolUse('t', 'list_jobs', {})]);
    const turn = await runAsk([], 'loop', deps);
    expect(deps.calls).toHaveLength(6);
    expect(turn.reply).toBe('That took too many steps; try asking more specifically.');
  });

  it('drops proposed actions when it gives up after too many steps', async () => {
    const turn = await runAsk([], 'loop', fake([toolUse('t', 'create_task', { title: 'T' })]));
    expect(turn.reply).toBe('That took too many steps; try asking more specifically.');
    expect(turn.actions).toEqual([]);
  });

  it('sums usage per call', async () => {
    const turn = await runAsk([], 'hi', fake([toolUse('t', 'list_jobs', {}), text('ok')]));
    expect(turn.usage).toHaveLength(2);
    expect(turn.usage[0]).toMatchObject({ call: 'ask', model: 'claude-sonnet-5-5', inputTokens: 1000, outputTokens: 100 });
    expect(turn.usage[0].costUsd).toBeCloseTo(0.003);
  });

  const resultsOf = (deps: { calls: unknown[][] }) => (deps.calls[1].at(-1) as { content: { tool_use_id: string; content: string; is_error?: boolean }[] }).content;

  it('rejects unknown tools without running them', async () => {
    const run = vi.fn(async () => []);
    const deps = fake([toolUse('t1', 'drop_tables', {}), text('no')], run);
    await runAsk([], 'x', deps);
    expect(run).not.toHaveBeenCalled();
    expect(resultsOf(deps)[0]).toMatchObject({ tool_use_id: 't1', is_error: true, content: '{"error":"Unknown tool"}' });
  });

  it('handles read and action in one turn, and keeps actions even on end_turn', async () => {
    const two = { content: [{ type: 'tool_use' as const, id: 'a', name: 'list_jobs', input: {} }, { type: 'tool_use' as const, id: 'b', name: 'create_task', input: { title: 'T' } }], usage, stop_reason: 'end_turn' };
    const deps = fake([two, text('done')]);
    const turn = await runAsk([], 'x', deps);
    expect(resultsOf(deps).map((r) => r.tool_use_id)).toEqual(['a', 'b']);
    expect(turn.actions).toEqual([{ id: 'b', type: 'create_task', summary: 'create task', params: { title: 'T' } }]);
  });

  it('feeds a throwing read tool back as an error and dedupes links', async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue([{ name: 'A', href: '/a' }, { name: 'A2', href: '/a' }]);
    const deps = fake([toolUse('t1', 'list_jobs', {}), toolUse('t2', 'list_jobs', {}), text('ok')], run);
    const turn = await runAsk([], 'x', deps);
    expect(JSON.parse(resultsOf(deps)[0].content)).toEqual({ error: 'boom' });
    expect(resultsOf(deps)[0].is_error).toBe(true);
    expect(turn.links).toEqual([{ label: 'A', href: '/a' }]);
  });
});

describe('runAsk links', () => {
  it('keeps only in-app paths and prefers a record label', async () => {
    const run = vi.fn(async () => [
      { name: 'smoke', label: 'B-1009 smoke', href: '/bids/b1' },
      { name: 'js', href: 'javascript:alert(1)' },
      { name: 'ext', href: '//evil.test/x' },
      { name: 'abs', href: 'https://evil.test' },
    ]);
    const turn = await runAsk([], 'x', fake([toolUse('t1', 'list_bids', {}), text('ok')], run));
    expect(turn.links).toEqual([{ label: 'B-1009 smoke', href: '/bids/b1' }]);
  });
});

describe('isAppHref', () => {
  it('accepts only same-origin paths', () => {
    expect(isAppHref('/bids/abc')).toBe(true);
    for (const bad of ['/\\evil.test/x', '/\t/evil.test', '//evil.test', 'javascript:alert(1)', 'https://evil.test', 'bids/abc', null]) {
      expect(isAppHref(bad)).toBe(false);
    }
  });
});
