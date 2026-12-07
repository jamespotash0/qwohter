import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { send, state } = vi.hoisted(() => ({
  send: vi.fn(), state: { pending: false, doc: {} as Record<string, unknown>, contact: undefined as unknown },
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/auth', () => ({ useUser: () => ({ id: 'me' }) }));
vi.mock('@/hooks/queries/useSentLinks', () => ({
  useSendQuote: () => ({ mutateAsync: send, isPending: state.pending }),
  useSendDocument: () => state.doc,
  useCustomer: () => ({ data: state.contact }),
}));
import { SendDialog } from '@/components/features/bids/SendDialog';
import { SendError, type ReadyDocument } from '@/services/sendQuoteService';
import { forgetInMemory, markOpened } from '@/components/features/bids/documentOpened';
import { EngineError } from '@/services/proposalDocumentService';
import { CHANGED } from '@shared/signing/send.ts';
import { NEWER } from '@shared/signing/settle.ts';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const ready: ReadyDocument = { renderId: id(4), variationId: id(2), versionId: id(3), number: '1001', total: '$28,992.60', deposit: '40% ($11,597.04)', validityDays: 45, writtenId: id(6), madeOutTo: { company: 'Hartwell Builders' } };
const bid = { id: id(1), organization_id: id(9), proposal_number: '1001', contact_id: 'c', client_name: 'Jane H', client_company: 'Hartwell Builders' };
const one = [{ id: id(2), number: '1001', name: 'Base', sellCents: 2899260 }];
const look = vi.fn(), close = vi.fn();
const dialog = (props = {}) => (
  <MemoryRouter>
    <SendDialog bid={bid as never} versions={[{ id: id(3), number: 2 }]} options={one} variationId={id(2)} onPick={vi.fn()} opened={1} onClose={close} onLook={look} {...props} />
  </MemoryRouter>
);
const url = 'http://localhost/sign/abc';
const primary = () => screen.getByRole('button', { name: /^Send to|^Sending/ });

describe('SendDialog', () => {
  beforeEach(() => {
    send.mockReset(); look.mockReset(); close.mockReset();
    state.pending = false;
    forgetInMemory(); markOpened('me', id(2), id(4), id(6));
    state.contact = { full_name: 'Jane Hartwell', emails: ['jane@example.test'], company_name: 'Other' };
    state.doc = { data: ready, isFetching: false, error: null, refetch: vi.fn() };
  });

  it('names what goes out and sends the document it prepared', async () => {
    send.mockResolvedValue({ tokenId: 't', signingUrl: url, emailSent: true, emailError: null, resent: false });
    render(dialog());
    expect(screen.getByText('Version 2')).toBeTruthy();
    expect(screen.getByText('$28,992.60')).toBeTruthy();
    expect(screen.getByText('40% ($11,597.04)')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send to jane@example.test' }));
    await screen.findByText('Proposal Sent');
    expect(send).toHaveBeenCalledWith({
      proposalId: id(1), variationId: id(2), versionId: id(3), renderId: id(4),
      client: { name: 'Jane Hartwell', email: 'jane@example.test', company: 'Hartwell Builders' }, message: null, expiresInDays: 45,
    });
    expect(screen.getByDisplayValue(url)).toBeTruthy();
  });

  it('cannot be sent twice or closed while sending', () => {
    state.pending = true;
    render(dialog());
    expect(primary()).toBeDisabled();
    fireEvent.submit(primary().closest('form')!);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(send).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('waits for the document', () => {
    state.doc = { data: undefined, isFetching: true, error: null };
    const { rerender } = render(dialog());
    expect(primary()).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Getting the document ready');
    state.doc = { ...state.doc, waiting: true };
    rerender(dialog());
    expect(screen.getByRole('status')).toHaveTextContent('still being written');
    expect(primary()).toBeDisabled();
  });

  it('lists what the server says to fix', async () => {
    send.mockRejectedValue(new SendError('Not sent: 2 to fix first.', ['1 line needs review.', 'Quote.pdf is off by $4.00.']));
    render(dialog());
    fireEvent.click(primary());
    expect(await screen.findByText('Not sent: 2 to fix first.')).toBeTruthy();
    expect(screen.getAllByRole('listitem').map(l => l.textContent)).toEqual(['1 line needs review.', 'Quote.pdf is off by $4.00.']);
  });

  it('keeps the link when the email fails, and tries again with the same send', async () => {
    send.mockResolvedValueOnce({ tokenId: 't', signingUrl: url, emailSent: false, emailError: 'Email service not configured', resent: false });
    render(dialog());
    fireEvent.click(primary());
    await screen.findByText('Email Not Sent');
    expect(screen.getByDisplayValue(url)).toBeTruthy();
    expect(screen.queryByText(/not configured/)).toBeNull();

    send.mockRejectedValueOnce(new SendError("The proposal wasn't sent. Try again."));
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByDisplayValue(url)).toBeTruthy();

    send.mockResolvedValueOnce({ tokenId: 't', signingUrl: url, emailSent: true, emailError: null, resent: true });
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    await screen.findByText('Proposal Sent');
    expect(send.mock.calls[2]).toEqual(send.mock.calls[0]);
  });

  it('says a newer link went out, and keeps what was typed', async () => {
    send.mockRejectedValue(new SendError(NEWER));
    render(dialog());
    fireEvent.change(screen.getByLabelText('Company (optional)'), { target: { value: 'Beta Co' } });
    fireEvent.click(primary());
    expect((await screen.findByRole('alert')).textContent).toBe(NEWER);
    expect(screen.getByDisplayValue('Beta Co')).toBeTruthy();
    expect(primary()).toBeEnabled();
    expect(state.doc.refetch).not.toHaveBeenCalled();
  });

  it("doesn't offer to email an old link again once a newer one went out", async () => {
    send.mockResolvedValueOnce({ tokenId: 't', signingUrl: url, emailSent: false, emailError: null, resent: false });
    render(dialog());
    fireEvent.click(primary());
    await screen.findByText('Email Not Sent');
    send.mockRejectedValueOnce(new SendError(NEWER));
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    await screen.findByText(NEWER);
    expect(screen.queryByRole('button', { name: 'Try Again' })).toBeNull();
    expect(screen.queryByDisplayValue(url)).toBeNull();
    expect(screen.queryByText(/The link is ready/)).toBeNull();
  });

  it('offers Look It Over when trying the email again finds a changed document', async () => {
    send.mockResolvedValueOnce({ tokenId: 't', signingUrl: url, emailSent: false, emailError: null, resent: false });
    const { rerender } = render(dialog());
    fireEvent.click(primary());
    await screen.findByText('Email Not Sent');
    send.mockRejectedValueOnce(new SendError(CHANGED));
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    await screen.findByText(CHANGED);
    expect(screen.getByDisplayValue(url)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try Again' })).toBeNull();
    expect(state.doc.refetch).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Look It Over' }));
    expect(look).toHaveBeenCalledWith(id(2));
    rerender(dialog({ opened: null })); rerender(dialog({ opened: 2 }));
    expect(primary()).toBeEnabled();
  });

  it('says who the document is made out to when that differs, and still sends', () => {
    render(dialog());
    expect(screen.queryByText(/made out to/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Company/), { target: { value: ' hartwell  builders ' } });
    expect(screen.queryByText(/made out to/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Company/), { target: { value: 'Other Co' } });
    expect(screen.getByText(/made out to Hartwell Builders/)).toBeTruthy();
    expect(primary()).toBeEnabled();
  });

  it('names the variation even when there is only one', () => {
    render(dialog());
    expect(screen.getByText('Base')).toBeTruthy();
  });

  it('must be looked over again when the document changed', async () => {
    send.mockRejectedValue(new SendError(CHANGED));
    render(dialog());
    fireEvent.click(primary());
    await screen.findByText(CHANGED);
    expect(state.doc.refetch).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Send to/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Look It Over' }));
    expect(look).toHaveBeenCalledWith(id(2));
  });

  it('marks the field that is wrong, without sending', async () => {
    state.contact = { full_name: 'Jane Hartwell', emails: [], company_name: null };
    render(dialog());
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText("Enter the customer's email address.")).toBeTruthy();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveFocus());
    expect(send).not.toHaveBeenCalled();
  });

  it('points to Knowledge when there is no proposal style', () => {
    state.doc = { data: undefined, isFetching: false, error: new EngineError('Set up your proposal kit first.', 409) };
    render(dialog());
    expect(screen.getByRole('link', { name: /Proposal Style/ })).toHaveAttribute('href', '/knowledge/proposal-style');
    expect(primary()).toBeDisabled();
  });

  it('offers a choice only when there are several variations', () => {
    render(dialog({ options: [...one, { id: id(5), number: '1001.2', name: 'Upgrade', sellCents: 1 }] }));
    expect(screen.getByRole('combobox', { name: 'Variation' })).toBeTruthy();
  });

  it("can't be sent until this person has opened what the AI wrote, however often it is reopened", () => {
    forgetInMemory();
    const { rerender } = render(dialog());
    for (const opened of [null, 2]) rerender(dialog({ opened }));
    expect(screen.getByText(/haven't opened it yet/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Send/ })).toBeNull();
    fireEvent.submit(screen.getByLabelText('Email').closest('form')!);
    expect(send).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/^Message/), { target: { value: 'Hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look It Over' }));
    expect(look).toHaveBeenCalledWith(id(2));
    markOpened('me', id(2), id(4), id(6));
    rerender(dialog({ opened: null }));
    rerender(dialog({ opened: 3 }));
    expect(primary()).toBeEnabled();
    expect(screen.getByLabelText(/^Message/)).toHaveValue('Hello');
  });

  it('asks again for a text the AI wrote since, and for a variation not opened, but not after a refresh by code', () => {
    const { rerender } = render(dialog());
    const showing = (data: object) => { state.doc = { ...state.doc, data: { ...ready, ...data } }; rerender(dialog()); return !!screen.queryByRole('button', { name: /^Send to/ }); };
    expect(showing({ renderId: id(7) })).toBe(true);
    expect(showing({ renderId: id(8), writtenId: id(8) })).toBe(false);
    expect(showing({ variationId: id(5), renderId: id(9), writtenId: id(9) })).toBe(false);
  });
});
