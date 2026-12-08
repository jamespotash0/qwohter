import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { setStatus, links } = vi.hoisted(() => ({ setStatus: vi.fn(), links: [] as unknown[] }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/hooks/queries/useSentLinks', () => ({ useSentLinks: () => ({ data: links, error: null }), useCancelLink: () => ({ isPending: false }) }));
vi.mock('@/components/features/bids/SentLinks', () => ({ SentLinks: () => <p>who has it</p> }));
vi.mock('@/services/bidsService', async original => ({ ...(await original<object>()), setBidStatus: setStatus }));
import { StatusMenu } from '@/components/features/bids/StatusMenu';

const two = [{ id: 'a', name: 'Kwik-Wall', label: '1001.1 Kwik-Wall' }, { id: 'b', name: 'Modernfold', label: '1001.2 Modernfold' }];
const open = (status: string) => fireEvent.keyDown(screen.getByRole('button', { name: `Status: ${status}` }), { key: 'Enter' });
const pick = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }));
const show = (status: string, choices = two, sent = false) => {
  render(<QueryClientProvider client={new QueryClient()}><StatusMenu proposalId="p" status={status} sent={sent} versions={[]} currentVersionId={null} variations={choices} choices={choices} currentId="b" onSendAgain={vi.fn()} /></QueryClientProvider>);
};

describe('StatusMenu', () => {
  beforeEach(() => { setStatus.mockReset().mockResolvedValue(undefined); links.length = 0; });

  it('asks which variation was won, starting with the one on screen', async () => {
    show('Submitted');
    open('Submitted'); pick('Won');
    expect(setStatus).not.toHaveBeenCalled();
    const ask = within(await screen.findByRole('alertdialog'));
    expect(ask.getByRole('radio', { name: '1001.2 Modernfold' })).toBeChecked();
    fireEvent.click(ask.getByRole('radio', { name: '1001.1 Kwik-Wall' }));
    fireEvent.click(ask.getByRole('button', { name: 'Mark as won' }));
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith('p', 'Won', 'a'));
  });

  it('asks before rejecting, with nothing to pick', async () => {
    show('Draft');
    open('Draft'); pick('Rejected');
    const ask = within(await screen.findByRole('alertdialog'));
    expect(ask.queryByRole('radio')).toBeNull();
    fireEvent.click(ask.getByRole('button', { name: 'Mark as rejected' }));
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith('p', 'Rejected', undefined));
  });

  it('has nothing to pick when there is one variation', async () => {
    show('Draft', two.slice(0, 1));
    open('Draft'); pick('Won');
    const ask = within(await screen.findByRole('alertdialog'));
    expect(ask.queryByRole('radio')).toBeNull();
    fireEvent.click(ask.getByRole('button', { name: 'Mark as won' }));
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith('p', 'Won', 'a'));
  });

  it('keeps the question open with the reason when it fails', async () => {
    setStatus.mockRejectedValue(new Error('This proposal is locked (won/rejected).'));
    show('Draft');
    open('Draft'); pick('Rejected');
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Mark as rejected' }));
    expect(await screen.findByText('This proposal is locked (won/rejected).')).toBeTruthy();
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('offers three choices: sending sets Submitted by itself', () => {
    show('Draft'); open('Draft');
    expect(screen.getAllByRole('menuitem').map(i => i.textContent)).toEqual(['On-Hold', 'Won', 'Rejected']);
  });

  it('goes on hold without asking', async () => {
    show('Submitted'); open('Submitted'); pick('On-Hold');
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith('p', 'On-Hold', undefined));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each([[true, 'Submitted'], [false, 'Draft']])('comes off hold to where it was (sent: %s)', async (sent, back) => {
    show('On-Hold', two, sent); open('On-Hold'); pick('Take off hold');
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith('p', back, undefined));
  });

  it.each(['Won', 'Rejected'])('is only a label once %s with nothing sent', status => {
    show(status);
    expect(screen.getByText(status)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps the sent links reachable once won', async () => {
    links.push({ id: 'l' });
    show('Won'); open('Won');
    expect(screen.getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Sent links']);
    pick('Sent links');
    expect(await screen.findByText('who has it')).toBeTruthy();
  });
});
