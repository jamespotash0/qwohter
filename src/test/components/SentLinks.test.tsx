import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { SentLink } from '@/services/sendQuoteService';

const { cancel, pdf, state } = vi.hoisted(() => ({ cancel: vi.fn(), pdf: vi.fn(), state: { links: [] as unknown[] } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/hooks/queries/useSentLinks', () => ({
  useSentLinks: () => ({ data: state.links, error: null }),
  useCancelLink: () => ({ mutateAsync: cancel, isPending: false }),
}));
vi.mock('@/services/sendQuoteService', async original => ({ ...(await original<object>()), signedPdfUrl: pdf }));
import { SentLinks } from '@/components/features/bids/SentLinks';

const link = (over: Partial<SentLink> = {}): SentLink => ({
  id: 'a', access_token: 'tok', client_name: 'Jane Hartwell', client_email: 'jane@example.test', client_company: null, status: 'Pending',
  created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-01T12:00:00Z', first_viewed_at: null, signed_at: null, expires_at: '2099-01-01T12:00:00Z',
  proposal_version_id: 'v1', variation_id: 'x', total_cents: 2899260, documentNumber: '1001.1', signedPdfPath: null, emailed: true, ...over,
});
const again = vi.fn();
const show = (status = 'Submitted', current = 'v1') => render(
  <SentLinks proposalId="p" status={status} versions={[{ id: 'v1', number: 1 }, { id: 'v2', number: 2 }]} currentVersionId={current} variations={[{ id: 'x', name: 'Base' }, { id: 'y', name: 'Upgrade' }]} onSendAgain={again} />
);

describe('SentLinks', () => {
  beforeEach(() => { cancel.mockReset(); pdf.mockReset(); again.mockReset(); state.links = [link()]; });

  it('shows who got what, and cancels only after asking', async () => {
    cancel.mockRejectedValue(new Error('This link was already signed, replaced or cancelled.'));
    show();
    const row = screen.getByRole('listitem');
    for (const text of ['Jane Hartwell', 'Sent', /1001\.1 Base/, /Version 1/, /\$28,992\.60/]) expect(within(row).getByText(text)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Link' }));
    expect(cancel).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel Link' }));
    expect(cancel).toHaveBeenCalledWith('a');
    expect(await screen.findByText(/already signed/)).toBeTruthy();
  });

  it('a dead link can be sent again but not copied or cancelled', () => {
    state.links = [link({ expires_at: '2026-01-01T00:00:00Z' })];
    show();
    expect(screen.getByText('Expired')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Copy|Cancel/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send Again' }));
    expect(again).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });

  it('says on its own row when a link still offers an older version', () => {
    state.links = [link({ id: 'b', client_name: 'Sam', proposal_version_id: 'v2' }), link()];
    show('Submitted', 'v2');
    const [current, older] = screen.getAllByRole('listitem');
    expect(within(older!).getByText('Jane Hartwell can still sign the older version 1 ($28,992.60). Send again or cancel the link.')).toBeTruthy();
    expect(within(current!).queryByText(/can still sign/)).toBeNull();
  });

  it('says when the email never went out', () => {
    state.links = [link({ emailed: false })];
    show();
    expect(screen.getByText(/email didn't go out/)).toBeTruthy();
  });

  it('a signed link opens its PDF, and nothing more can be sent', async () => {
    const tab = { location: { href: '' }, close: vi.fn(), opener: {} };
    vi.spyOn(window, 'open').mockReturnValue(tab as never);
    pdf.mockResolvedValue('https://files.example.test/signed');
    state.links = [link({ status: 'Signed', signed_at: '2026-12-02T12:00:00Z', signedPdfPath: 'o/p.pdf' })];
    show('Won');
    expect(screen.queryByRole('button', { name: 'Send Again' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open Signed PDF' }));
    await waitFor(() => expect(tab.location.href).toBe('https://files.example.test/signed'));
    expect(pdf).toHaveBeenCalledWith('o/p.pdf');
  });
});
