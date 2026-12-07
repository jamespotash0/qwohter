import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { url } = vi.hoisted(() => ({ url: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/services/attachmentsService', () => ({ getDownloadUrl: url }));
import { FilesPanel } from '@/components/features/bids/FilesPanel';

const file = (id: string, o: object = {}) => ({ id, attachment_id: id, kind: 'quote', status: 'done', error: null, variation_id: 'a', check_result: { ok: true, flags: [] }, created_at: '2026', ...o });
const show = (documents: object[], over: object = {}) => render(
  <FilesPanel documents={documents as never} fileNames={{ q: 'quote.pdf', d: 'plans.pdf' }} filePaths={{ q: 'o/q.pdf', d: 'o/d.pdf' }} quoteLabel={() => '1001.1'} startOpen onAdd={vi.fn()} {...over} />
);

describe('FilesPanel', () => {
  beforeEach(() => { url.mockReset().mockResolvedValue('https://files.test/q'); });

  it('says what each file is and whether it is used', () => {
    show([file('q'), file('d', { kind: 'drawing', check_result: null, variation_id: null })]);
    expect(screen.getByRole('button', { name: /quote\.pdf/ })).toHaveTextContent('Quote, matches its total');
    expect(screen.getByRole('button', { name: /quote\.pdf/ })).toHaveTextContent('1001.1');
    expect(screen.getByRole('button', { name: /plans\.pdf/ })).toHaveTextContent('Drawing, not used for pricing');
  });

  it('warns while folded', () => {
    show([file('q', { check_result: { ok: false, flags: [{ message: 'x' }] } })], { startOpen: false });
    expect(screen.queryByText('quote.pdf')).toBeNull();
    expect(screen.getByText('1 needs a look')).toBeTruthy();
  });

  it('folds once there is a price, unless the dealer chose', () => {
    const { rerender } = show([file('q')]);
    const ui = (startOpen: boolean) => <FilesPanel documents={[file('q')] as never} fileNames={{ q: 'quote.pdf' }} filePaths={{}} quoteLabel={() => null} startOpen={startOpen} onAdd={vi.fn()} />;
    rerender(ui(false));
    expect(screen.queryByText('quote.pdf')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Files/ }));
    expect(screen.getByText('quote.pdf')).toBeTruthy();
  });

  it('opens a file in a new tab, or says it could not', async () => {
    const tab = { opener: {}, location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as never);
    show([file('q')]);
    fireEvent.click(screen.getByRole('button', { name: /quote\.pdf/ }));
    await waitFor(() => expect(tab.location.href).toBe('https://files.test/q'));
    expect(url).toHaveBeenCalledWith('o/q.pdf');
    url.mockResolvedValue(null);
    fireEvent.click(screen.getByRole('button', { name: /quote\.pdf/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent("quote.pdf couldn't be opened. Try again.");
    expect(tab.close).toHaveBeenCalled();
  });

  it('takes no files on a locked proposal', () => {
    show([file('q')], { onAdd: undefined });
    expect(screen.queryByRole('button', { name: 'Add files' })).toBeNull();
  });
});
