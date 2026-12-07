// A saved document as a PDF, for sending and for downloading.
import { fmtCents } from '../bid/money.ts';
import type { Priced } from '../bid/types.ts';
import { LOGO_BUCKET, type Logo, NO_LOGO, logoFrom } from '../proposal-engine/logo.ts';

/** An answer for the dealer, as opposed to a fault for the log. */
export class Refused extends Error {
  readonly status: number;
  readonly issues?: string[];
  constructor(status: number, message: string, issues?: string[]) { super(message); this.status = status; this.issues = issues; }
}

// The renderer gives up after 30 s; the rest is its cold start.
const RENDER_MS = 55_000;
const SLOW = 'Making the PDF took too long. Try again.';
export const NO_PDF = "The PDF couldn't be made. Try again.";

export async function renderPdf(html: string, env: { url?: string; secret?: string }, fetcher: typeof fetch = fetch, retry = true): Promise<Uint8Array> {
  if (!env.url || !env.secret) throw new Error('PDF_RENDER_URL or PDF_RENDER_SECRET is not set');
  let res: Response;
  try {
    res = await fetcher(env.url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-render-secret': env.secret }, body: JSON.stringify({ html }), signal: AbortSignal.timeout(RENDER_MS),
    });
  } catch (e) {
    console.error('[make-pdf] renderer not reached', e);
    throw (e as Error)?.name === 'TimeoutError' ? new Refused(504, SLOW) : new Refused(502, NO_PDF);
  }
  if (res.ok && res.headers.get('content-type')?.includes('application/pdf')) return new Uint8Array(await res.arrayBuffer());
  const { error } = await res.json().catch(() => ({ error: '' }));
  console.error('[make-pdf] renderer refused', res.status, error);
  // Chrome went away mid-render; the same document usually prints the second time.
  if (res.status === 503 && retry) {
    await new Promise((r) => setTimeout(r, Math.min(Number(res.headers.get('retry-after')) || 2, 5) * 1000));
    return renderPdf(html, env, fetcher, false);
  }
  // Its 422s name what is wrong with the document, for the dealer.
  if (res.status === 422 && error) throw new Refused(422, error);
  if (res.status === 413) throw new Refused(422, 'This document is too large for a PDF. Use a smaller logo.');
  if (res.status === 504) throw new Refused(504, SLOW);
  throw new Refused(502, NO_PDF);
}

/** The company's logo as it is now. One that can't be read never blocks the document. */
// deno-lint-ignore no-explicit-any
export async function readLogo(supabase: any, orgId: string, logoData: { logo_url?: unknown } | null): Promise<Logo> {
  const path = logoData?.logo_url;
  if (typeof path !== 'string' || !path.startsWith(`${orgId}/`) || path.includes('..')) return NO_LOGO;
  const { data, error } = await supabase.storage.from(LOGO_BUCKET).download(path);
  if (!error && data) return logoFrom(new Uint8Array(await data.arrayBuffer()));
  console.error('[make-pdf] logo not read', error?.message);
  return NO_LOGO;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const IDS = ['proposalId', 'variationId', 'renderId'] as const;
export type DownloadRequest = Record<typeof IDS[number], string>;

export function downloadRequest(body: unknown): DownloadRequest | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  for (const k of IDS) if (typeof b[k] !== 'string' || !UUID.test(b[k] as string)) return { error: `${k} is required` };
  return Object.fromEntries(IDS.map((k) => [k, b[k]])) as DownloadRequest;
}

/** A saved document and its version can only disagree through a fault; such a document must never leave the app. */
export function matchesPrice(printedTotal: unknown, totals: { variations?: Pick<Priced['variations'][number], 'variationId' | 'sellCents'>[] } | null, variationId: string): boolean {
  const v = totals?.variations?.find((x) => x.variationId === variationId);
  return !!v && printedTotal === fmtCents(v.sellCents);
}
