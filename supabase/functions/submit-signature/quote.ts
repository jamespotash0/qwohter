// Signing a quote: the signed PDF is stored first, then the database takes the signature and wins the proposal in one step.
// The same copy index.ts loads: a second one would double its memory.
//@ts-ignore
import * as pdfLib from 'https://esm.sh/pdf-lib@1.17.1';
import { isEmail } from '../_shared/signing/email.ts';
import { type QuotePositions, signQuotePdf, signaturePng } from '../_shared/signing/quote-pdf.ts';
import { MAYBE_SIGNED, settleSignature } from '../_shared/signing/settle.ts';
import { type BlockCode, blocked } from '../_shared/signing/status.ts';

// deno-lint-ignore no-explicit-any
type Client = any;
interface Token { id: string; unsigned_pdf_path: string; unsigned_pdf_hash: string | null; signature_positions: QuotePositions | null }
interface Signer {
  signatureData: unknown; signatureType: 'Draw' | 'Type' | null; signatureFont?: unknown; signerName: unknown; signerEmail: unknown; signerCompany?: unknown;
  timeZone?: unknown; ipAddress: string; userAgent: string;
}
/** retry: certainly nothing was saved and trying again can work, so the page shows the error on the form. */
export type Signed = { pdf: Uint8Array; url: string } | { status: number; error: string; code?: BlockCode; retry?: true };

const RETRY = "Your signature wasn't saved. Please try again.";
const short = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 254;

/** pdfBytes must already have passed the hash check. */
export async function signQuote(admin: Client, token: Token, pdfBytes: Uint8Array, s: Signer): Promise<Signed> {
  const png = await signaturePng(s.signatureData);
  if (!png || !s.signatureType) return { status: 400, error: 'Please add your signature again.', retry: true };
  if (!short(s.signerName) || !short(s.signerEmail) || !isEmail(s.signerEmail.trim()) || (s.signerCompany && !short(s.signerCompany))) return { status: 400, error: 'Please check your name and email.', retry: true };
  if (!token.signature_positions || !token.unsigned_pdf_hash) {
    console.error('[submit-signature] quote link without positions or hash', token.id);
    return { status: 500, error: "This proposal can't be signed online. Please contact the sender." };
  }

  let pdf: Uint8Array;
  try {
    pdf = await signQuotePdf(pdfLib, pdfBytes, token.signature_positions, png, { name: s.signerName, signedAt: new Date(), timeZone: s.timeZone, ip: s.ipAddress });
  } catch (e) {
    // The PDF was read when it was sent, so what failed is the image.
    console.error('[submit-signature] signature not drawn', e);
    return { status: 400, error: 'Please add your signature again.', retry: true };
  }

  // Unique per attempt: the loser of a double submit deletes its own file, never the winner's.
  const path = token.unsigned_pdf_path.replace(/_unsigned_[^/]*$/, `_signed_${crypto.randomUUID()}.pdf`);
  const files = admin.storage.from('proposal-documents');
  const { error: uploadError } = await files.upload(path, pdf, { contentType: 'application/pdf', upsert: false });
  if (uploadError) {
    console.error('[submit-signature] signed PDF not saved', uploadError.message);
    return { status: 500, error: RETRY, retry: true };
  }

  const signature = {
    token_id: token.id, signer_name: s.signerName.trim(), signer_email: s.signerEmail.trim(), signer_company: s.signerCompany || null,
    signature_type: s.signatureType, signature_data: s.signatureData, signature_font: typeof s.signatureFont === 'string' ? s.signatureFont.slice(0, 100) : null,
    signed_pdf_path: path, ip_address: s.ipAddress, user_agent: s.userAgent,
  };
  const outcome = await settleSignature({
    accept: () => admin.rpc('accept_quote_signature', { p: signature }),
    isSaved: async () => !!(await admin.from('proposal_signatures').select('id').eq('signed_pdf_path', path).maybeSingle()).data,
    dropPdf: async () => {
      const { error } = await files.remove([path]);
      if (error) console.error('[submit-signature] refused PDF not deleted', path, error.message);
    },
  });
  if (outcome === 'failed') return { status: 500, error: RETRY, retry: true };
  if (outcome === 'unknown') return { status: 500, error: MAYBE_SIGNED };
  if (outcome !== 'ok') {
    const block = blocked(outcome);
    return { status: 409, error: block.message, code: block.code };
  }
  const { data: link, error: linkError } = await files.createSignedUrl(path, 604800).catch((e: Error) => ({ data: null, error: e }));
  if (linkError) console.error('[submit-signature] no link to the signed PDF', linkError.message);
  return { pdf, url: link?.signedUrl ?? '' };
}
