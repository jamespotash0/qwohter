// The editor page with its real header, bar and preview; the chat, the frame and the network are stand-ins.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { doc, run, download } = vi.hoisted(() => ({ doc: { value: {} as Record<string, unknown> }, run: vi.fn(), download: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/auth', () => ({ useUser: () => ({ id: 'me' }) }));
vi.mock('@/lib/realtimeSubscriptions', () => ({ useRealtimeSubscription: () => {} }));
vi.mock('@/hooks/queries/useProposalDocument', () => ({ docKeys: { outcome: () => ['outcome'], review: () => ['review'] }, useProposalDocument: () => ({ run, tried: false, ...doc.value }) }));
vi.mock('@/hooks/queries/useSentLinks', async original => ({ ...(await original<object>()), useSentLinks: () => ({ data: [], error: null }) }));
vi.mock('@/services/downloadProposalService', async original => ({ ...(await original<object>()), downloadQuote: download }));
vi.mock('@/components/features/bids/ChatPanel', () => ({ ChatPanel: ({ variationId }: { variationId?: string }) => <p>chat on {variationId ?? 'a new one'}</p> }));
vi.mock('@/components/features/bids/DocumentFrame', () => ({ DocumentFrame: ({ html }: { html: string }) => <div data-testid="frame">{html.includes('HELLO') ? 'HELLO' : ''}</div> }));
vi.mock('@/components/features/bids/OpenedWatch', () => ({ OpenedWatch: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
import BidWorkspace from '@/pages/BidWorkspace';
import { bidKeys } from '@/hooks/queries/useBids';
import { price } from '@shared/bid/pricing.ts';
import { snapshotFrom } from '@shared/bid/snapshot.ts';

const line = (id: string, variation_id: string) => ({
  id, variation_id, manufacturer: 'M', part_number: 'P', description: 'Wall', options: [], tag: null, product_type: null, spec_section: null, quantity: 1, unit: 'EA',
  net_unit_cents: 1000, net_ext_cents: 1000, category: 'product', status: 'ok', removed_at: null, created_at: '2026', line_no: 1, source_document_id: null,
});
const VARIATIONS = [{ id: 'a', name: 'Kwik-Wall', sort: 0, status: 'active' }, { id: 'b', name: 'Modernfold', sort: 1, status: 'active' }];

function setup({ count = 2, status = 'Draft', search = '' } = {}) {
  const variations = VARIATIONS.slice(0, count);
  const lines = variations.map(v => line(`l-${v.id}`, v.id));
  const snapshot = snapshotFrom(variations, lines);
  const version = (id: string, number: number) => ({ id, number, snapshot, ops: [], totals: price(snapshot, []), diff: [], created_at: '2026-12-07T10:00:00Z', parent_id: null });
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  qc.setQueryData(bidKeys.detail('p'), {
    bid: { id: 'p', organization_id: 'o', proposal_number: '1001', project_name: 'Divider', status, current_version_id: count ? 'v3' : null, won_variation_id: status === 'Won' ? 'a' : null, client_name: 'Jane', client_company: 'Hartwell' },
    variations, lines, documents: [], messages: [], wording: [], fileNames: {}, versions: count ? [version('v3', 3), version('v2', 2)] : [],
  });
  const Where = () => <p data-testid="url">{useLocation().search}</p>;
  render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[`/bids/p${search}`]}><Where /><Routes><Route path="/bids/:bidId" element={<BidWorkspace />} /></Routes></MemoryRouter></QueryClientProvider>);
}
const saved = (proposalVersionId = 'v3') => ({ renderId: 'r', variationId: 'a', proposalVersionId, html: '<p>HELLO</p>' });
const downloadButton = () => screen.getByRole('button', { name: /Download PDF/ });

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  run.mockReset(); download.mockReset().mockResolvedValue(undefined);
  doc.value = { styleSaved: true, saved: saved() };
});

describe('the proposal editor', () => {
  it.each(['', '?tab=document', '?tab=sent'])('always shows the document, with no tabs (%s)', search => {
    setup({ search });
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByTestId('frame')).toHaveTextContent('HELLO');
  });

  it.each([0, 1, 2])('always offers a new variation (%i so far)', count => {
    setup({ count });
    expect(screen.getByRole('button', { name: /New variation/ })).toBeEnabled();
  });

  it('a new variation waits for its quote, and the chat knows', () => {
    setup();
    expect(screen.getByText('chat on a')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /New variation/ }));
    expect(screen.getByText('chat on a new one')).toBeTruthy();
  });

  it('downloads what is on screen', async () => {
    setup();
    fireEvent.click(downloadButton());
    await waitFor(() => expect(download).toHaveBeenCalledWith({ proposalId: 'p', variationId: 'a', renderId: 'r', fileName: '1001.1 Divider.pdf' }));
  });

  it("says why a download didn't work", async () => {
    download.mockRejectedValue(new Error('Making the PDF took too long. Try again.'));
    setup();
    fireEvent.click(downloadButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Making the PDF took too long. Try again.');
  });

  it.each([
    ['no document', { saved: null, styleSaved: false }],
    ['one being written', { saved: saved(), slot: { variationId: 'a', since: Date.now() } }],
    ['one behind the applied price', { saved: saved('v2') }],
  ])('does not download with %s', (_, value) => {
    doc.value = { styleSaved: true, ...value };
    setup();
    expect(downloadButton()).toBeDisabled();
  });

  it('marks a document that could not be brought up to date, and offers to retry', () => {
    doc.value = { styleSaved: true, saved: saved('v2'), outcome: { error: { text: 'Writing the document took too long.', style: false, fresh: false } } };
    setup();
    expect(screen.getByText(/This document still shows version 2\. Version 3 couldn't be written\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(run).toHaveBeenCalled();
  });

  it('a won proposal can be downloaded but not sent', () => {
    setup({ status: 'Won', count: 1 });
    expect(downloadButton()).toBeEnabled();
    expect(screen.queryByRole('button', { name: /^Send/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /New variation/ })).toBeNull();
  });
});
