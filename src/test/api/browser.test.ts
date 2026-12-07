// Drives the real renderer with a real headless Chrome (chrome-headless-shell). Needs CHROME_PATH and puppeteer-core; otherwise skipped, visibly.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { printDocument } from '../../../supabase/functions/_shared/proposal-engine/print.ts';

type Render = (html: string) => Promise<Uint8Array>;

async function why(): Promise<string> {
  if (!process.env.CHROME_PATH) return 'CHROME_PATH is not set';
  if (/\.app\/Contents\/MacOS/.test(process.env.CHROME_PATH)) return 'CHROME_PATH is a desktop app (it opens windows); use a headless build';
  try { await import(/* @vite-ignore */ 'puppeteer-core'.slice()); } catch { return 'puppeteer-core is not installed'; }
  return '';
}
const skip = await why();

async function load(env: Record<string, string> = {}): Promise<{ htmlToPdf: Render }> {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  vi.resetModules();
  return import('../../../api/_browser.ts');
}

// Text items per page, as the signing scan sees them.
async function pages(pdf: Uint8Array): Promise<string[][]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf), verbosity: 0 }).promise;
  const out: string[][] = [];
  for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((it) => ('str' in it ? it.str : '')).filter((s) => s.trim()));
  return out;
}
const rejection = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
const leftovers = () => execFileSync('ps', ['-axo', 'command']).toString().split('\n').filter((l) => /\/render-[A-Za-z0-9]{6}\b/.test(l) && !l.includes('vitest')).length;
const profiles = () => readdirSync(tmpdir()).filter((f) => /^render-[A-Za-z0-9]{6}$/.test(f)).length;
const wrap = (b: string) => printDocument(b, 't');

describe.skipIf(skip)('real Chrome renderer', () => {
  let htmlToPdf: Render;
  let listener: http.Server;
  let hits: string[] = [];
  let url = '';
  beforeAll(async () => {
    listener = http.createServer((req, res) => { hits.push(req.url ?? ''); res.writeHead(200); res.end('x'); });
    await new Promise<void>((r) => listener.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(listener.address() as { port: number }).port}`;
    ({ htmlToPdf } = await load());
  });
  afterAll(() => { listener.close(); vi.unstubAllEnvs(); });

  it('sends no request anywhere but data: (a local listener gets zero hits)', async () => {
    hits = [];
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const hostile = [
      `<img src="${url}/a">`, `<link rel="stylesheet" href="${url}/b.css"><link rel="prefetch" href="${url}/c">`,
      `<style>@import url("${url}/d.css"); body{background:url(${url}/e)} @font-face{font-family:x;src:url(${url}/f)}</style><p style="font-family:x">t</p>`,
      `<iframe src="${url}/g"></iframe><object data="${url}/h"></object>`, `<meta http-equiv="refresh" content="0;url=${url}/i">`,
      `<base href="${url}/"><img src="rel.png">`, `<img src="file:///etc/passwd"><iframe src="file:///etc/passwd"></iframe>`,
      `<img src="http://169.254.169.254/latest/meta-data/">`, `<svg xmlns="http://www.w3.org/2000/svg"><image href="${url}/j"/></svg>`,
      `<video src="${url}/k" autoplay></video><form action="${url}/l"></form><a href="${url}/m">x</a>`,
    ];
    // Raw documents on purpose: without printDocument's CSP only the renderer's own blocking is left to stop them.
    for (const h of hostile) await htmlToPdf(`<!doctype html><html><head><title>t</title></head><body>${h}<img src="${png}"></body></html>`);
    expect(hits).toEqual([]);
  }, 60_000);

  it('runs no JavaScript', async () => {
    hits = [];
    const pdf = await htmlToPdf(`<!doctype html><body><p id="p">static</p><script>document.getElementById('p').textContent='JSRAN';fetch('${url}/js')</script><img src="x" onerror="document.title='JSRAN'" onload="document.title='JSRAN'"></body>`);
    const text = (await pages(pdf)).flat().join(' ');
    expect(text).toContain('static');
    expect(text).not.toContain('JSRAN');
    expect(hits).toEqual([]);
  });

  it('prints letter pages with accents and symbols', async () => {
    const [p1] = await pages(await htmlToPdf(wrap('<p>José Núñez − 5 × 3 – “quoted” ‘x’</p>')));
    expect(p1.join(' ')).toContain('José Núñez − 5 × 3 – “quoted” ‘x’');
  });

  it('never clips a price: a 180-character part number wraps and the price is on the page', async () => {
    const out = await pages(await htmlToPdf(wrap(`<table><tr><td>${'XJ9'.repeat(60)}</td><td>desc</td><td>$9,999.00</td></tr></table><p>${'W'.repeat(300)} $8,888.00</p>`)));
    const text = out.flat();
    expect(text).toContain('$9,999.00');
    expect(text.join('')).toContain('XJ9'.repeat(60));
    expect(text.join(' ')).toContain('$8,888.00');
  });

  it('scales a wide table to the page instead of cutting it off', async () => {
    const th = Array.from({ length: 8 }, (_, i) => `<th style="white-space:nowrap">Column heading ${i}</th>`).join('');
    const td = Array.from({ length: 7 }, (_, i) => `<td style="white-space:nowrap">Operable wall ${i}</td>`).join('') + '<td style="white-space:nowrap">$9,999.00</td>';
    const out = await pages(await htmlToPdf(wrap(`<table><thead><tr>${th}</tr></thead><tbody><tr>${td}</tr></tbody></table>`)));
    expect(out.flat()).toContain('$9,999.00');
    expect(out.flat()).toContain('Column heading 7');
  });

  it('answers a table too wide to read, and text hidden by a fixed box, with a reason (422 upstream)', async () => {
    const wide = `<table style="white-space:nowrap"><tr>${'<td>Column heading text</td>'.repeat(25)}</tr></table>`;
    const e1 = await rejection(htmlToPdf(wrap(wide)));
    expect(e1?.name).toBe('Unrenderable');
    expect(e1?.message).toMatch(/too wide/);
    const e2 = await rejection(htmlToPdf(wrap(`<div style="height:50px;overflow:hidden">${'<p>line</p>'.repeat(30)}</div>`)));
    expect(e2?.name).toBe('Unrenderable');
    expect(e2?.message).toMatch(/hidden/);
  });

  it('hides images that did not load', async () => {
    const out = await pages(await htmlToPdf(wrap(`<p>before</p><img src="${url}/nope.png" alt="Acme logo"><img src="[object Object]" alt="broken"><p>after</p>`)));
    expect(out.flat().join(' ')).not.toMatch(/Acme logo|broken/);
  });

  it('keeps the signature line as one text item on the same page as its block, wherever the page ends', async () => {
    const filler = (n: number) => Array.from({ length: n }, (_, i) => `<p>Paragraph ${i} of the terms.</p>`).join('');
    const sig = '<p style="text-transform:uppercase;letter-spacing:6px !important;font-variant:small-caps;text-align:justify">Signature: ' + '_'.repeat(30) + ' Date: ______</p>';
    let moved = 0;
    for (let n = 20; n <= 30; n++) {
      const out = await pages(await htmlToPdf(wrap(`${filler(n)}<div data-block="whatever"><h3>Accept this</h3><p>First line of the closing text.</p><p>Second line of the closing text.</p>${sig}<p>Printed name: ____</p><p>Title: ____</p></div>`)));
      const at = (re: RegExp) => out.findIndex((p) => p.some((s) => re.test(s)));
      const line = out.flat().filter((s) => s.includes('Signature') && s.includes('____'));
      expect(line, `n=${n}`).toHaveLength(1);
      expect(line[0]).toContain('Date');
      expect(at(/Accept this/), `n=${n}`).toBe(at(/Signature: _/));
      expect(at(/Printed name/), `n=${n}`).toBe(at(/Signature: _/));
      expect(at(/First line/), `n=${n}`).toBe(at(/Signature: _/));
      expect(at(/Title: _/), `n=${n}`).toBe(at(/Signature: _/));
      if (at(/Accept this/) > at(/Paragraph 0 /)) moved++;
    }
    expect(moved).toBeGreaterThan(0); // the sweep did cross a page boundary
  }, 60_000);

  it('finds only the customer\'s line when the dealer\'s comes first', async () => {
    const U = '_'.repeat(30);
    const out = await pages(await htmlToPdf(wrap(`<p>Dealer Signature: ${U} Date: ______</p><p>Customer Signature: ${U} Date: ______</p>`)));
    expect(out.flat().filter((s) => s.includes('Signature') && s.includes('____'))).toHaveLength(1);
  });

  it('stops a render that runs too long (Timeout) and leaves no Chrome or profile behind', async () => {
    const before = [leftovers(), profiles()];
    const { htmlToPdf: slow } = await load({ PDF_RENDER_TIMEOUT_MS: '300' });
    const e = await rejection(slow(wrap('<p>x</p>'.repeat(10))));
    expect(e?.name).toBe('Timeout');
    await new Promise((r) => setTimeout(r, 4500)); // a launch that finishes after the deadline is closed on arrival
    expect([leftovers(), profiles()]).toEqual(before);
  }, 30_000);

  it('kills a wedged Chrome and its child processes, not just the one it started', async () => {
    const before = [leftovers(), profiles()];
    const { htmlToPdf: stuck } = await load({ PDF_RENDER_TIMEOUT_MS: '3000' });
    const e = await rejection(stuck(wrap('<div>'.repeat(150000))));
    expect(['Timeout', 'Unrenderable']).toContain(e?.name);
    await new Promise((r) => setTimeout(r, 1500));
    expect([leftovers(), profiles()]).toEqual(before);
  }, 60_000);

  it('cleans up after success, after a 422, and after a killed browser', async () => {
    const before = [leftovers(), profiles()];
    const { htmlToPdf: run } = await load({ PDF_RENDER_TIMEOUT_MS: '30000' });
    await run(wrap('<p>ok</p>'));
    await rejection(run(wrap(`<table style="white-space:nowrap"><tr>${'<td>Column heading text</td>'.repeat(25)}</tr></table>`)));
    const { htmlToPdf: tiny } = await load({ PDF_RENDER_MAX_RSS_MB: '1' });
    const e = await rejection(tiny(wrap('<p>Paragraph of text.</p>'.repeat(20000))));
    expect(e?.name).toBe('Unrenderable');
    expect(e?.message).toMatch(/too complex/);
    expect([leftovers(), profiles()]).toEqual(before);
  }, 60_000);
});

if (skip) describe('real Chrome renderer', () => { it.skip(`skipped: ${skip}`, () => undefined); });
