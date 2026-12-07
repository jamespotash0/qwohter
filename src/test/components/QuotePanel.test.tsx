import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const { links, asked } = vi.hoisted(() => ({ links: { data: [] as unknown[] }, asked: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/hooks/queries/useSentLinks', () => ({ useSentLinks: (id?: string) => { asked(id); return links; } }));
vi.mock('@/components/features/bids/LinesPanel', () => ({ LinesPanel: () => null }));
import { QuotePanel } from '@/components/features/bids/QuotePanel';

const link = (id: string, name: string, version = 'v2') => ({ id, client_name: name, client_email: `${id}@x.test`, status: 'Pending', created_at: '2026', expires_at: null, proposal_version_id: version, total_cents: 2899260 });
const show = (status = 'Submitted') => {
  const variation = { id: 'x', name: 'Base' };
  const totals = { variations: [{ variationId: 'x', sellCents: 3000000, costCents: 1, profitCents: 1, margin: 0.1, taxCents: 0, lines: [] }] };
  const data = { bid: { id: 'p', proposal_number: '1', status, current_version_id: 'v3' }, lines: [{ variation_id: 'x' }], documents: [], versions: [{ id: 'v2', number: 2 }, { id: 'v3', number: 3 }] };
  render(<QuotePanel {...({ data, variations: [variation], current: variation, priced: totals, stored: totals, sells: new Map(), versionNumber: 3, unapplied: [], locked: false } as never as Parameters<typeof QuotePanel>[0])} />);
};

describe('QuotePanel', () => {
  it('warns by the total that an older version can still be signed', () => {
    links.data = [link('c', 'Ann', 'v3'), link('a', 'Jane Hartwell')];
    show();
    expect(screen.getByText('Jane Hartwell can still sign the older version 2 ($28,992.60). Send again, or cancel the link in the Sent tab.')).toBeTruthy();
  });

  it('counts the others instead of listing them', () => {
    links.data = [link('a', 'Jane'), link('b', 'Sam')];
    show();
    expect(screen.getByText(/^Jane can still sign .* and 1 more older link is open\. Send again, or cancel the links in the Sent tab\.$/)).toBeTruthy();
  });

  it('says nothing, and asks for no links, unless the proposal is out for signature', () => {
    links.data = [link('a', 'Jane')];
    show('Draft');
    expect(asked).toHaveBeenLastCalledWith(undefined);
    expect(screen.queryByText(/can still sign/)).toBeNull();
  });
});
