import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EditorHeader } from '@/components/features/bids/EditorHeader';

const show = (rename?: (name: string) => Promise<unknown>) => render(<EditorHeader title="New proposal" detail="P1001" onBack={() => {}} {...(rename ? { rename } : {})} />);
const edit = (value: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Rename New proposal' }));
  const box = screen.getByLabelText('Proposal name');
  fireEvent.change(box, { target: { value } });
  return box;
};

describe('renaming a proposal', () => {
  it('saves on Enter', async () => {
    const rename = vi.fn(async () => {});
    show(rename);
    fireEvent.keyDown(edit('  Harbor Point Ballroom '), { key: 'Enter' });
    await waitFor(() => expect(rename).toHaveBeenCalledExactlyOnceWith('Harbor Point Ballroom'));
  });
  it('saves when clicking away, once', async () => {
    const rename = vi.fn(async () => {});
    show(rename);
    const box = edit('Atrium');
    fireEvent.blur(box); fireEvent.blur(box);
    await waitFor(() => expect(screen.queryByLabelText('Proposal name')).toBeNull());
    expect(rename).toHaveBeenCalledTimes(1);
  });
  it('Escape, a blank name or the same name change nothing', () => {
    const rename = vi.fn(async () => {});
    show(rename);
    fireEvent.keyDown(edit('x'), { key: 'Escape' });
    fireEvent.keyDown(edit('   '), { key: 'Enter' });
    fireEvent.keyDown(edit('New proposal'), { key: 'Enter' });
    expect(rename).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: /New proposal/ })).toBeTruthy();
  });
  it('keeps what was typed when it fails, and says why', async () => {
    show(async () => { throw new Error('Only draft proposals can be edited.'); });
    fireEvent.keyDown(edit('Atrium'), { key: 'Enter' });
    expect(await screen.findByText('Only draft proposals can be edited.')).toBeTruthy();
    expect(screen.getByDisplayValue('Atrium')).toBeTruthy();
  });
  it('is only a title once it has been sent', () => {
    show();
    expect(screen.queryByRole('button', { name: /Rename/ })).toBeNull();
  });
});
