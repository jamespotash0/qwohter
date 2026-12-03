import { describe, expect, it, vi } from 'vitest';
import { runAsk, type AskDeps } from '@shared/ask/run.ts';
import { SETUP_CONFIG } from '@shared/proposal-setup/tools.ts';
import { setupUserContent } from '@shared/proposal-setup/prompt.ts';

const usage = { input_tokens: 1000, output_tokens: 100 };
type Reply = Awaited<ReturnType<AskDeps['callModel']>>;
const toolUse = (id: string, name: string, input: unknown): Reply => ({ content: [{ type: 'tool_use', id, name, input }], usage, stop_reason: 'tool_use' });
const text = (t: string): Reply => ({ content: [{ type: 'text', text: t }], usage, stop_reason: 'end_turn' });

function fake(replies: Reply[]) {
  const sent: { system: string; messages: unknown[] }[] = [];
  let i = 0;
  const runReadTool = vi.fn(async (name: string) => (name === 'read_kit' ? { rules_md: '', locked_blocks: {}, terms: {} } : []));
  const deps: AskDeps = {
    runReadTool,
    callModel: async (req) => { sent.push(JSON.parse(JSON.stringify(req))); return replies[Math.min(i++, replies.length - 1)]!; },
  };
  return { deps, sent, runReadTool };
}

describe('setup assistant run', () => {
  it('turns uploaded samples into a save_rules proposal without writing anything', async () => {
    const rules = '# Proposal rules: Acme\n## Voice\nPlain.';
    const { deps, sent, runReadTool } = fake([
      toolUse('t1', 'read_kit', {}),
      toolUse('t2', 'save_rules', { rules_md: rules, summary: 'Save the drafted rules' }),
      text('Here are the rules I drafted. One question: do you quote one wall per proposal or several?'),
    ]);
    const message = setupUserContent('I added a.pdf.', [{ filename: 'a.pdf', base64: 'QUJD' }]);
    const turn = await runAsk([], message, deps, SETUP_CONFIG);

    // The PDF reaches the model on this turn.
    const first = sent[0]!.messages[0] as { content: { type: string }[] };
    expect(first.content[0]!.type).toBe('document');
    expect(sent[0]!.system).toContain('one question at a time');
    // Reads only: the save is a proposal for the dealer to confirm.
    expect(runReadTool.mock.calls.map((c) => c[0])).toEqual(['read_kit']);
    expect(turn.actions).toEqual([{ id: 't2', type: 'save_rules', summary: 'Save the drafted rules', params: { rules_md: rules } }]);
    expect(turn.usage[0]).toMatchObject({ call: 'setup', model: 'claude-sonnet-5-5' });
  });

  it('sends an acceptance block without the signature marker back to the model', async () => {
    const { deps, sent } = fake([
      toolUse('t1', 'save_locked_block', { name: 'acceptance', html: '<p>Accepted.</p>', summary: 'Save acceptance' }),
      text('Fixed.'),
    ]);
    const turn = await runAsk([], 'go', deps, SETUP_CONFIG);
    expect(turn.actions).toEqual([]);
    const result = (sent[1]!.messages.at(-1) as { content: { is_error?: boolean; content: string }[] }).content[0]!;
    expect(result.is_error).toBe(true);
    expect(result.content).toContain('Signature: ____');
  });
});
