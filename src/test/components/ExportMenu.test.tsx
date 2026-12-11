// The Copy to menu: apps not connected yet point to Settings; several variations mean picking one.
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const s = vi.hoisted(() => ({ connected: false, exportGoogleDoc: vi.fn(async () => 'https://docs.google.com/d/1') }));
vi.mock('@/hooks/queries/useGoogleConnection', () => ({ useGoogleConnection: () => ({ data: { isConnected: s.connected } }) }));
vi.mock('@/services/downloadProposalService', () => ({ exportGoogleDoc: s.exportGoogleDoc }));
vi.mock('@/components/ui/sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), loading: vi.fn() } }));
import { ExportMenu } from '@/components/features/bids/ExportMenu';

const tab = { location: { href: '' }, close: vi.fn() };
beforeEach(() => {
  s.connected = false;
  s.exportGoogleDoc.mockClear();
  tab.location.href = '';
  vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
});

function show(docs: Parameters<typeof ExportMenu>[0]['docs']) {
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<ExportMenu proposalId="p" orgId="o" docs={docs} />} />
        <Route path="/settings" element={<p>Settings page</p>} />
      </Routes>
    </MemoryRouter>
  );
  fireEvent.keyDown(screen.getByRole('button', { name: 'Copy to…' }), { key: 'Enter' });
}

it('sends an app that is not connected to Settings', async () => {
  show([{ variationId: 'v1', renderId: 'r1' }]);
  fireEvent.click(await screen.findByRole('menuitem', { name: /Google Docs.*Connect/ }));
  expect(await screen.findByText('Settings page')).toBeTruthy();
  expect(s.exportGoogleDoc).not.toHaveBeenCalled();
});

it('exports the one document and opens the Doc', async () => {
  s.connected = true;
  show([{ variationId: 'v1', renderId: 'r1' }]);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Google Docs' }));
  await waitFor(() => expect(tab.location.href).toBe('https://docs.google.com/d/1'));
  expect(s.exportGoogleDoc).toHaveBeenCalledWith({ proposalId: 'p', variationId: 'v1', renderId: 'r1' });
});

it('asks which variation when there are several', async () => {
  s.connected = true;
  show([{ variationId: 'v1', label: '1001.1 Fabric' }, { variationId: 'v2', label: '1001.2 Glass' }]);
  fireEvent.keyDown(await screen.findByRole('menuitem', { name: 'Google Docs' }), { key: 'ArrowRight' });
  fireEvent.click(await screen.findByRole('menuitem', { name: '1001.2 Glass' }));
  await waitFor(() => expect(s.exportGoogleDoc).toHaveBeenCalledWith({ proposalId: 'p', variationId: 'v2', renderId: undefined }));
});

it('bulk copies every variation and reports the failures', async () => {
  s.connected = true;
  s.exportGoogleDoc.mockRejectedValueOnce(new Error('no doc'));
  const { useBulkCopy } = await import('@/components/features/bids/ExportMenu');
  const { renderHook, act } = await import('@testing-library/react');
  const { result } = renderHook(() => useBulkCopy('o'), { wrapper: MemoryRouter });
  await act(() => result.current.copy([{ id: 'p1' }, { id: 'p2', variations: [{ id: 'v1' }, { id: 'v2' }] }]));
  expect(s.exportGoogleDoc).toHaveBeenCalledTimes(3);
  expect(s.exportGoogleDoc).toHaveBeenLastCalledWith({ proposalId: 'p2', variationId: 'v2' });
});
