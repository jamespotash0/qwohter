import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { start, finish } = vi.hoisted(() => ({ start: vi.fn(), finish: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/services/bidsService', async original => ({ ...(await original<object>()), startChangeOrder: start, finishChangeOrder: finish }));
import { ChangeOrderBar, StartChangeOrder } from '@/components/features/bids/ChangeOrder';
import { withQuoteDetails } from '@/utils/bidProposalRows';

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const co = { id: 'co', title: 'Add a pass door', change_order_number: '1042 CO-1', from_version_id: 'v1' };
const bar = (over = {}) => wrap(<ChangeOrderBar changeOrder={co} versionId="v2" wasCents={500000} nowCents={560000} unapplied={false} {...over} />);
const answer = (name: string) => { fireEvent.click(screen.getByRole('button', { name })); fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name })); };

beforeEach(() => { start.mockReset().mockResolvedValue(undefined); finish.mockReset().mockResolvedValue(undefined); });

describe('starting a change order', () => {
  it('needs to say what is changing', async () => {
    const close = vi.fn();
    wrap(<StartChangeOrder proposalId="p" open onClose={close} />);
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("What's changing?"), { target: { value: 'Add a pass door' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(start).toHaveBeenCalledWith('p', 'Add a pass door', ''));
    await waitFor(() => expect(close).toHaveBeenCalled());
  });
});

describe('finishing a change order', () => {
  it('shows the price change, and approves the version on screen', async () => {
    bar();
    expect(screen.getByText('$5,000.00 to $5,600.00 (+$600.00)')).toBeTruthy();
    answer('Approve');
    await waitFor(() => expect(finish).toHaveBeenCalledWith('co', true, 'v2'));
  });
  it("can't approve before a new price, or with line changes it would leave out", () => {
    const { unmount } = bar({ versionId: 'v1' });
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    unmount();
    bar({ unapplied: true });
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });
  it('can always be discarded, and says why when it fails', async () => {
    finish.mockRejectedValue(new Error('This change order was already closed.'));
    bar({ versionId: 'v1' });
    answer('Discard');
    expect(await screen.findByText('This change order was already closed.')).toBeTruthy();
    expect(finish).toHaveBeenCalledWith('co', false, 'v1');
  });
});

it('a won job is listed at its contract price while a change is being priced', () => {
  const row = (status: string) => withQuoteDetails({ flow: 'quote', status, total_value: 5000 } as never, { variations: [], maxSellCents: 560000 } as never).total_value;
  expect([row('Won'), row('Draft')]).toEqual([5000, 5600]);
});
