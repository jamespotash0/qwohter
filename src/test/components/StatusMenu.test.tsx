import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { setStatus } = vi.hoisted(() => ({ setStatus: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/hooks/queries/useSentLinks', () => ({ useSentLinks: () => ({ data: [], error: null }), useCancelLink: () => ({ isPending: false }) }));
vi.mock('@/services/bidsService', async original => ({ ...(await original<object>()), setBidStatus: setStatus }));
import { StatusMenu } from '@/components/features/bids/StatusMenu';

const two = [{ id: 'a', name: 'Kwik-Wall', label: '1001.1 Kwik-Wall' }, { id: 'b', name: 'Modernfold', label: '1001.2 Modernfold' }];
const show = (status: string, choices = two) => {
  render(<QueryClientProvider client={new QueryClient()}><StatusMenu proposalId="p" status={status} versions={[]} currentVersionId={null} variations={choices} choices={choices} currentId="b" onSendAgain={vi.fn()} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: new RegExp(status) }));
};

describe('StatusMenu', () => {
  beforeEach(() => { setStatus.mockReset().mockResolvedValue(undefined); });

  it('asks which variation was won, starting with the one on screen', async () => {
    show('Submitted');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as won' }));
    expect(setStatus).not.toHaveBeenCalled();
    const ask = within(await screen.findByRole('alertdialog'));
    expect(ask.getByRole('radio', { name: '1001.2 Modernfold' })).toBeChecked();
    fireEvent.click(ask.getByRole('radio', { name: '1001.1 Kwik-Wall' }));
    fireEvent.click(ask.getByRole('button', { name: 'Mark as won' }));
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith('p', 'Won', 'a'));
  });

  it('asks before rejecting, with nothing to pick', async () => {
    show('Draft');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as rejected' }));
    const ask = within(await screen.findByRole('alertdialog'));
    expect(ask.queryByRole('radio')).toBeNull();
    fireEvent.click(ask.getByRole('button', { name: 'Mark as rejected' }));
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith('p', 'Rejected', undefined));
  });

  it('has nothing to pick when there is one variation', async () => {
    show('Draft', two.slice(0, 1));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as won' }));
    const ask = within(await screen.findByRole('alertdialog'));
    expect(ask.queryByRole('radio')).toBeNull();
    fireEvent.click(ask.getByRole('button', { name: 'Mark as won' }));
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith('p', 'Won', 'a'));
  });

  it('keeps the question open with the reason when it fails', async () => {
    setStatus.mockRejectedValue(new Error('This proposal is locked (won/rejected).'));
    show('Draft');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as rejected' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Mark as rejected' }));
    expect(await screen.findByText('This proposal is locked (won/rejected).')).toBeTruthy();
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it.each(['Won', 'Rejected'])('offers no change once %s', status => {
    show(status);
    expect(screen.queryByRole('button', { name: /Mark as/ })).toBeNull();
  });
});
