// The public signing page with the real service; only the network and the drawing canvas are stand-ins.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));
vi.mock('@/lib/analytics', () => ({ trackEvent: () => {} }));
vi.mock('@/components/features/signing/SignatureCanvas', () => ({
  SignatureCanvas: ({ onChange }: { onChange: (d: object) => void }) => <button onClick={() => onChange({ type: 'draw', data: 'data:image/png;base64,AAAA' })}>draw it</button>,
}));
import { ProposalSigningPage } from '@/pages/ProposalSigningPage';
import { blocked } from '@shared/signing/status.ts';
import { MAYBE_SIGNED } from '@shared/signing/settle.ts';

const page = {
  proposal: { proposal_number: '1001' }, organization: {}, pdfUrl: '',
  signingToken: { id: 't', client_name: 'Jane', client_email: 'jane@example.test', client_company: null, status: 'Viewed', expires_at: null },
};
let answer: unknown;
const says = (status: number, body: unknown) => ({ data: null, error: { message: 'non-2xx', context: new Response(JSON.stringify(body), { status }) } });
const submits = () => invoke.mock.calls.filter(c => c[0] === 'submit-signature');

async function signAs(name: string) {
  render(<MemoryRouter initialEntries={['/sign/tok']}><Routes><Route path="/sign/:token" element={<ProposalSigningPage />} /></Routes></MemoryRouter>);
  fireEvent.change(await screen.findByLabelText('Your Name'), { target: { value: name } });
  fireEvent.click(screen.getByText('Add signature'));
  fireEvent.click(await screen.findByText('draw it'));
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: /Sign & Submit/ }));
}

describe('ProposalSigningPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    invoke.mockReset().mockImplementation((fn: string) => Promise.resolve(fn === 'submit-signature' ? answer : { data: page, error: null }));
  });

  it('shows an error the customer can fix on the form, with everything they entered, and signs on the next try', async () => {
    answer = says(500, { error: "Your signature wasn't saved. Please try again.", retry: true });
    await signAs('Jane Q. Hartwell');
    expect(await screen.findByRole('alert')).toHaveTextContent("Your signature wasn't saved. Please try again.");
    expect(screen.getByLabelText('Your Name')).toHaveValue('Jane Q. Hartwell');
    expect(screen.getByAltText('Your signature')).toBeTruthy();
    answer = { data: { signedPdfUrl: 'https://x/signed' }, error: null };
    fireEvent.click(screen.getByRole('button', { name: /Sign & Submit/ }));
    expect(await screen.findByText('Signed Successfully!')).toBeTruthy();
    expect(submits()[1]![1].body).toEqual(submits()[0]![1].body);
    expect(submits()[1]![1].body).toMatchObject({ signerName: 'Jane Q. Hartwell', signerEmail: 'jane@example.test' });
  });

  it.each<[string, unknown, string]>([
    ...['already_signed', 'revoked', 'expired', 'closed'].map(code => [code, says(409, { error: blocked(code).message, code }), blocked(code).message] as [string, unknown, string]),
    ['a link nobody knows', says(404, { error: 'Invalid or expired signing link' }), 'Invalid or expired signing link'],
    ['a signature that may be saved', says(500, { error: MAYBE_SIGNED }), MAYBE_SIGNED],
    ["a gateway's answer", says(504, { message: 'upstream timed out' }), MAYBE_SIGNED],
    ['no answer', { data: null, error: { message: 'Failed to send a request', context: new TypeError('Failed to fetch') } }, MAYBE_SIGNED],
  ])('never returns to the form after %s', async (_, reply, text) => {
    answer = reply;
    await signAs('Jane');
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Sign & Submit/ })).toBeNull();
  });

  it('offline, nothing is sent and the form stays', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await signAs('Jane');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/offline/));
    expect(submits()).toHaveLength(0);
    expect(screen.getByRole('button', { name: /Sign & Submit/ })).toBeEnabled();
  });
});
