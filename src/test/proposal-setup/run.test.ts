import { describe, expect, it, vi } from 'vitest';
import { runAsk, type AskDeps } from '@shared/ask/run.ts';
import { SETUP_CONFIG } from '@shared/proposal-setup/tools.ts';
import { attachSamples, setupUserContent } from '@shared/proposal-setup/prompt.ts';
import { nextProgress, partialText, type SetupProgress } from '@/lib/setupProgress';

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
    expect(sent[0]!.system).toContain('as a numbered list');
    // Reads only: the save is a proposal for the dealer to confirm.
    expect(runReadTool.mock.calls.map((c) => c[0])).toEqual(['read_kit']);
    expect(turn.actions).toEqual([{ id: 't2', type: 'save_rules', summary: 'Save the drafted rules', params: { rules_md: rules } }]);
    expect(turn.usage[0]).toMatchObject({ call: 'setup', model: 'claude-sonnet-5-5' });
  });

  it('saves an acceptance block without a signature line as a card', async () => {
    const { deps } = fake([
      toolUse('t1', 'save_locked_block', { name: 'acceptance', html: '<p>Accepted.</p>', summary: 'Save acceptance' }),
      text('Done.'),
    ]);
    const turn = await runAsk([], 'go', deps, SETUP_CONFIG);
    expect(turn.actions).toHaveLength(1);
  });

  it('shows one card per turn, so the dealer confirms each before the next', async () => {
    const { deps, sent } = fake([
      { content: [
        { type: 'tool_use', id: 't1', name: 'save_rules', input: { rules_md: '# R' } },
        { type: 'tool_use', id: 't2', name: 'set_terms', input: { depositPct: 33 } },
      ], usage, stop_reason: 'tool_use' },
      text('Here are your rules.'),
    ]);
    const turn = await runAsk([], 'go', deps, SETUP_CONFIG);
    expect(turn.actions.map((a) => a.type)).toEqual(['save_rules']);
    const results = (sent[1]!.messages.at(-1) as { content: { is_error?: boolean }[] }).content;
    expect(results[1]!.is_error).toBe(true);
  });

  it('keeps the samples on the first message every turn, cached', () => {
    const pdf = [{ filename: 'a.pdf', base64: 'QUJD' }];
    const { history, message } = attachSamples([{ role: 'user', content: 'I added a.pdf.' }, { role: 'assistant', content: 'Rules card' }], 'Saved.', pdf);
    const first = history[0]!.content as { type: string; cache_control?: unknown }[];
    expect(first[0]).toMatchObject({ type: 'document', cache_control: { type: 'ephemeral' } });
    expect(first[1]).toEqual({ type: 'text', text: 'I added a.pdf.' });
    expect(message).toBe('Saved.');
  });
});

describe('setup progress', () => {
  it('reads the text being written out of a partial tool input', () => {
    expect(partialText('{"rules_md": "# Rules\\n## Voice\\nFor')).toBe('# Rules\n## Voice\nFor');
    expect(partialText('{"name":"terms","html":"<p>One</p><p>Tw')).toBe('One\nTw');
    // A half-sent escape doesn't break it.
    expect(partialText('{"rules_md":"a\\')).toBe('a');
  });

  it('names the step and resets the text when a new one starts', () => {
    let p = { line: '', detail: '', raw: '' };
    p = nextProgress(p, { type: 'tool', name: 'save_rules' });
    p = nextProgress(p, { type: 'input', text: '{"rules_md":"# R' });
    expect(p).toMatchObject({ line: 'Writing up how you like your proposals…', detail: '# R' });
    p = nextProgress(p, { type: 'text', text: 'Here' });
    p = nextProgress(p, { type: 'text', text: ' they are' });
    expect(p).toMatchObject({ line: 'Putting my answer together…', detail: 'Here they are' });
  });

  it('keeps finished steps in order, once each', () => {
    let p: SetupProgress = { line: 'Analyzing your files…', detail: '', raw: '' };
    p = nextProgress(p, { type: 'tool', name: 'read_kit' });
    p = nextProgress(p, { type: 'tool', name: 'read_kit' });
    p = nextProgress(p, { type: 'tool', name: 'save_rules' });
    p = nextProgress(p, { type: 'text', text: 'Done' });
    p = nextProgress(p, { type: 'tool', name: 'list_samples' });
    expect(p.steps).toEqual(['Analyzing your files…', 'Writing up how you like your proposals…']);
  });
});
