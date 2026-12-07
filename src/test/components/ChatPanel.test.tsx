import { createRef, type ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { sendChat, apply, reject, write } = vi.hoisted(() => ({ sendChat: vi.fn(), apply: vi.fn(), reject: vi.fn(), write: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/services/bidsService', async original => ({ ...(await original<object>()), sendChat, applyProposal: apply, rejectProposal: reject }));
vi.mock('@/hooks/queries/useProposalDocument', () => ({ writeDocument: write }));
import { ChatPanel } from '@/components/features/bids/ChatPanel';
import { TooltipProvider } from '@/components/ui/tooltip';
import { classifyBlock } from '@/components/features/bids/documentState';
import { price } from '@shared/bid/pricing.ts';
import { snapshotFrom } from '@shared/bid/snapshot.ts';

const line = (id: string, variation_id: string) => ({
  id, variation_id, manufacturer: 'M', part_number: 'P', description: `Wall ${id}`, options: [], tag: null, product_type: null, spec_section: null, quantity: 1, unit: 'EA',
  net_unit_cents: 10000, net_ext_cents: 10000, category: 'product', status: 'ok', removed_at: null, created_at: '2026', line_no: 1, source_document_id: null, source_ref: null,
});
const snapshot = snapshotFrom([{ id: 'a', name: 'Kwik-Wall', sort: 0 }, { id: 'b', name: 'Modernfold', sort: 1 }], [line('1', 'a'), line('2', 'b')]);
const markup = (pct: number) => price(snapshot, [{ type: 'markup_pct', scope: { kind: 'all_product' }, pct, variationId: 'b' }]);
const suggestion = { id: 'm', role: 'assistant', content: 'Took 5% off.', state: 'proposed', variation_id: 'b', proposed_totals: markup(30), base_version_id: null, created_at: '2026-12-07T10:00:00Z', version_id: null, then_wording: null };
const names: Record<string, string> = { a: '1001.1 Kwik-Wall', b: '1001.2 Modernfold' };
const scope = classifyBlock('scope', 'Furnish and install');
const pricing = classifyBlock('pricing', 'Total $130.00');

type Props = ComponentProps<typeof ChatPanel>;
const base = {
  bid: { id: 'p', organization_id: 'o' }, messages: [], wording: [], versions: [], documents: [], fileNames: {}, filePaths: {}, lines: [line('1', 'a'), line('2', 'b')],
  quoteLabel: (id: string | null) => (id ? names[id]!.split(' ')[0]! : null), nameOf: (id: string | null) => (id ? names[id] ?? null : null), variationId: 'b', hasDocument: true, livePrice: markup(0),
  part: null, blocks: [scope, pricing], onPart: vi.fn(), sendIssues: null, unapplied: [], locked: null, picker: createRef<HTMLInputElement>(), field: createRef<HTMLTextAreaElement>(),
} as unknown as Props;

function show(over: Partial<Props> = {}) {
  const qc = new QueryClient();
  const ui = (o: Partial<Props>) => <QueryClientProvider client={qc}><MemoryRouter><TooltipProvider><ChatPanel {...base} {...o} /></TooltipProvider></MemoryRouter></QueryClientProvider>;
  const { rerender } = render(ui(over));
  return (next: Partial<Props>) => rerender(ui({ ...over, ...next }));
}
it('starts with words, not an upload box', () => {
  show({ lines: [], hasDocument: false, variationId: undefined });
  expect(screen.getByText(/Let's build this quote/)).toBeTruthy();
  expect(screen.queryByText('Upload quote files')).toBeNull();
});

const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const say = (text: string) => { fireEvent.change(box(), { target: { value: text } }); fireEvent.keyDown(box(), { key: 'Enter' }); };

beforeEach(() => {
  sendChat.mockReset().mockResolvedValue({ message: {} });
  apply.mockReset().mockResolvedValue({});
  reject.mockReset().mockResolvedValue(undefined);
  write.mockReset().mockResolvedValue('ok');
});

describe('ChatPanel', () => {
  it('names the variation it works on and sends it along', async () => {
    show();
    expect(screen.getByText('Working on 1001.2 Modernfold')).toBeTruthy();
    say('30% markup');
    await waitFor(() => expect(sendChat).toHaveBeenCalledWith('p', '30% markup', 'b'));
    expect(write).not.toHaveBeenCalled();
  });

  it('a picked text part goes straight to the document writer', async () => {
    const onPart = vi.fn();
    show({ part: scope, onPart });
    say('Shorter');
    await waitFor(() => expect(write).toHaveBeenCalledWith(expect.anything(), { proposalId: 'p', variationId: 'b', instruction: 'Shorter', selectionBlockId: 'scope' }));
    expect(sendChat).not.toHaveBeenCalled();
    await waitFor(() => expect(onPart).toHaveBeenCalledWith(null));
  });

  it('a picked price goes to the pricing chat', async () => {
    show({ part: pricing });
    say('Make it an even $120');
    await waitFor(() => expect(sendChat).toHaveBeenCalled());
    expect(write).not.toHaveBeenCalled();
  });

  it("passes on the dealer's own words when the chat says it is about wording", async () => {
    sendChat.mockResolvedValue({ wording: true });
    show();
    say('Make the intro warmer');
    await waitFor(() => expect(write).toHaveBeenCalledWith(expect.anything(), { proposalId: 'p', variationId: 'b', instruction: 'Make the intro warmer', selectionBlockId: null }));
  });

  it('stays with the variation it was asked on when the dealer switches', async () => {
    let answer!: (v: unknown) => void;
    sendChat.mockReturnValue(new Promise(r => { answer = r; }));
    const again = show();
    say('Make the intro warmer');
    await waitFor(() => expect(sendChat).toHaveBeenCalled());
    again({ variationId: 'a' });
    await act(async () => answer({ wording: true }));
    await waitFor(() => expect(write).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ variationId: 'b' })));
  });

  it('runs the wording half once, after Apply', async () => {
    show({ messages: [{ ...suggestion, then_wording: 'Say so in the intro' }] as never });
    expect(screen.getByText(/Say so in the intro/)).toBeTruthy();
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apply to quote' }));
    await waitFor(() => expect(write).toHaveBeenCalledWith(expect.anything(), { proposalId: 'p', variationId: 'b', instruction: 'Say so in the intro', selectionBlockId: null }));
    expect(apply.mock.invocationCallOrder[0]!).toBeLessThan(write.mock.invocationCallOrder[0]!);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it.each(['Change', 'a failed Apply'])('never runs it after %s', async how => {
    apply.mockRejectedValue(new Error('Things changed since this suggestion — ask again.'));
    show({ messages: [{ ...suggestion, then_wording: 'Say so in the intro' }] as never });
    fireEvent.click(screen.getByRole('button', { name: how === 'Change' ? 'Change' : 'Apply to quote' }));
    await waitFor(() => expect(how === 'Change' ? reject : apply).toHaveBeenCalled());
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    expect(write).not.toHaveBeenCalled();
  });

  it.each(['declined', 'failed'])('gives the words back when the change is %s, every time', async result => {
    write.mockResolvedValue(result);
    show({ part: scope });
    for (let i = 0; i < 2; i++) {
      say('Add a discount');
      await waitFor(() => expect(write).toHaveBeenCalledTimes(i + 1));
      await waitFor(() => expect(box()).toHaveValue('Add a discount'));
    }
  });

  it('gives the words back when the chat fails', async () => {
    sendChat.mockRejectedValue(new Error('offline'));
    show();
    say('30% markup');
    expect(await screen.findByText('offline')).toBeTruthy();
    expect(box()).toHaveValue('30% markup');
  });

  it('needs a price before it can change the wording', async () => {
    sendChat.mockResolvedValue({ wording: true });
    show({ hasDocument: false, blocks: [] });
    say('Make the intro warmer');
    expect(await screen.findByText('Apply a price first. Then I can change the wording.')).toBeTruthy();
    expect(write).not.toHaveBeenCalled();
    expect(box()).toHaveValue('Make the intro warmer');
  });

  it('every part can be picked from a list, for the keyboard', () => {
    const onPart = vi.fn();
    show({ onPart });
    fireEvent.change(screen.getByLabelText('Change'), { target: { value: 'scope' } });
    expect(onPart).toHaveBeenCalledWith(scope);
  });

  it('opens the lines of this variation before any price exists', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'See lines' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Wall 2')).toBeTruthy();
    expect(dialog.queryByText('Wall 1')).toBeNull();
  });

  it('warns about line changes that are not in a version yet', () => {
    show({ unapplied: ['1 line re-costed'], versionNumber: 3 });
    expect(screen.getByText(/Not applied since version 3/)).toHaveTextContent('1 line re-costed');
  });

  it('a locked proposal has no message box', () => {
    show({ locked: 'won' });
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
