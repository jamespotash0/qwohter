// POST {html} → PDF via headless Chrome. The HTML holds model-written and customer-file text, so it is treated as hostile:
// no JavaScript, and every request except data: is aborted. Caller authenticates with x-render-secret.
import { createHash, timingSafeEqual } from 'node:crypto';

const MAX_BYTES = 2 * 1024 * 1024;

const refuse = (status: number, error: string) => Response.json({ error }, { status });

// Hash both sides so lengths match and timingSafeEqual can't throw.
function secretOk(given: string | null): boolean {
  const secret = process.env.PDF_RENDER_SECRET;
  if (!secret || !given) return false;
  const h = (v: string) => createHash('sha256').update(v).digest();
  return timingSafeEqual(h(given), h(secret));
}

/** Reads at most MAX_BYTES; null if the body is bigger. Content-Length is a hint, the stream is the truth. */
async function readCapped(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length')) > MAX_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function POST(request: Request): Promise<Response> {
  if (!secretOk(request.headers.get('x-render-secret'))) return refuse(401, 'Unauthorized');
  const raw = await readCapped(request);
  if (raw === null) return refuse(413, 'Body too large');
  let html: unknown;
  try { html = (JSON.parse(raw) as { html?: unknown }).html; } catch { /* falls through */ }
  if (typeof html !== 'string') return refuse(400, 'Body must be {"html": string}');
  try {
    const { htmlToPdf } = await import('./_browser.js');
    const pdf = await htmlToPdf(html);
    return new Response(new Uint8Array(pdf), { headers: { 'content-type': 'application/pdf' } });
  } catch (e) {
    if (e instanceof Error && e.name === 'Timeout') { console.error('[render-pdf]', e.message); return refuse(504, 'Render timed out'); }
    if (e instanceof Error && e.name === 'Unrenderable') return refuse(422, e.message);
    if (e instanceof Error && e.name === 'Interrupted') return Response.json({ error: e.message }, { status: 503, headers: { 'retry-after': '2' } });
    console.error('[render-pdf] failed:', e instanceof Error ? e.name : 'error'); // never the html or secret
    return refuse(500, 'Render failed');
  }
}
