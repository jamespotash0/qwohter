import { describe, expect, it, vi } from 'vitest';
import { runAsk } from '@shared/ask/run.ts';
import type { AskDeps } from '@shared/ask/run.ts';
import { isActionTool } from '@shared/ask/tools.ts';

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

  it('sums usage per call', async () => {
    const turn = await runAsk([], 'hi', fake([toolUse('t', 'list_jobs', {}), text('ok')]));
    expect(turn.usage).toHaveLength(2);
    expect(turn.usage[0]).toMatchObject({ call: 'ask', model: 'claude-sonnet-5-5', inputTokens: 1000, outputTokens: 100 });
    expect(turn.usage[0].costUsd).toBeCloseTo(0.003);
  });
});
