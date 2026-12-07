// What a customer is told when signing a quote fails, and whether the page may offer the form again.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { drawn, settled } = vi.hoisted(() => ({ drawn: vi.fn(), settled: vi.fn() }));
vi.mock('https://esm.sh/pdf-lib@1.17.1', () => ({}));
vi.mock('../../../supabase/functions/_shared/signing/quote-pdf.ts', () => ({ signaturePng: async (v: unknown) => (v === 'bad' ? null : new Uint8Array(1)), signQuotePdf: drawn }));
vi.mock('../../../supabase/functions/_shared/signing/settle.ts', async (original) => ({ ...(await original<object>()), settleSignature: settled }));
import { signQuote } from '../../../supabase/functions/submit-signature/quote.ts';
import { MAYBE_SIGNED } from '../../../supabase/functions/_shared/signing/settle.ts';

const upload = vi.fn();
const admin = { storage: { from: () => ({ upload, createSignedUrl: async () => ({ data: { signedUrl: 'u' }, error: null }) }) } };
const token = { id: 't', unsigned_pdf_path: 'o/p/1_unsigned_x.pdf', unsigned_pdf_hash: 'h', signature_positions: {} as never };
const signer = { signatureData: 'ok', signatureType: 'Draw' as const, signerName: 'Jane', signerEmail: 'jane@example.test', ipAddress: '', userAgent: '' };
const sign = (over = {}, t = {}) => signQuote(admin, { ...token, ...t }, new Uint8Array(1), { ...signer, ...over });

describe('signQuote', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    drawn.mockReset().mockResolvedValue(new Uint8Array(1)); settled.mockReset().mockResolvedValue('ok'); upload.mockReset().mockResolvedValue({ error: null });
  });

  it('lets the customer try again when certainly nothing was saved', async () => {
    expect(await sign({ signatureData: 'bad' })).toMatchObject({ status: 400, retry: true });
    expect(await sign({ signerName: ' ' })).toMatchObject({ status: 400, retry: true });
    drawn.mockRejectedValueOnce(new Error('x'));
    expect(await sign()).toMatchObject({ status: 400, retry: true });
    upload.mockResolvedValueOnce({ error: { message: 'x' } });
    expect(await sign()).toMatchObject({ status: 500, retry: true });
    settled.mockResolvedValueOnce('failed');
    expect(await sign()).toMatchObject({ status: 500, retry: true });
  });

  it('never does when it may be saved, the link is finished, or trying again cannot help', async () => {
    settled.mockResolvedValueOnce('unknown');
    expect(await sign()).toEqual({ status: 500, error: MAYBE_SIGNED });
    for (const code of ['already_signed', 'revoked', 'expired', 'closed']) {
      settled.mockResolvedValueOnce(code);
      const answer = await sign();
      expect(answer).toMatchObject({ status: 409, code });
      expect(answer).not.toHaveProperty('retry');
    }
    expect(await sign({}, { signature_positions: null })).not.toHaveProperty('retry');
  });
});
