import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TooltipProvider } from '@/components/ui/tooltip';

const recent = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/lib/recentItems', () => ({ readRecent: () => recent.items }));
vi.mock('@/components/features/bids/useBidUpload', () => ({ useBidUpload: () => ({ busy: false, error: null, results: [], created: null, upload: vi.fn(), clear: vi.fn() }) }));
import { AskThread } from '@/components/features/dashboard/AskThread';

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ href: `/bids/${i}`, title: `Job ${i}`, kind: 'Proposal', at: i }));
const show = () => render(<MemoryRouter><TooltipProvider><AskThread orgId="o" greeting="Hi" subline="" /></TooltipProvider></MemoryRouter>);
beforeEach(() => { recent.items = []; });

describe('dashboard home', () => {
  it('offers four starting points', () => {
    const { container } = show();
    expect(container.querySelectorAll('.ask-chip')).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Start a proposal from a quote' })).toBeTruthy();
  });

  it('shows four recent items, and the rest in a popup', async () => {
    recent.items = items(9);
    show();
    expect(screen.getAllByRole('link', { name: /Job/ })).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'View more' }));
    const all = within(await screen.findByRole('dialog')).getAllByRole('link', { name: /Job/ });
    expect(all).toHaveLength(9);
    expect(all[8]!.getAttribute('href')).toBe('/bids/8');
  });

  it('has no View more when everything already shows', () => {
    recent.items = items(4);
    show();
    expect(screen.queryByRole('button', { name: 'View more' })).toBeNull();
  });
});
