// Drives the real renderer with a real headless Chrome (chrome-headless-shell). Needs CHROME_PATH and puppeteer-core; otherwise skipped, visibly.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { printDocument } from '../../../supabase/functions/_shared/proposal-engine/print.ts';
import { findQuoteBlanks } from '../../../supabase/functions/_shared/signing/quote-pdf.ts';
import { renderQuote } from '../../../supabase/functions/_shared/proposal-engine/repeat.ts';
import { validateQuote } from '../../../supabase/functions/_shared/proposal-engine/quote-validate.ts';
import { clash, closings, hostile, partNumbers } from '../proposal-engine/fixtures/closings.ts';
import { ITEMS, LOCKED, PRICING, TEMPLATE, line, quoteView } from '../proposal-engine/fixtures/quote.ts';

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
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf), verbosity: 0 }).promise;
  const out: string[][] = [];
  for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((it) => ('str' in it ? it.str : '')).filter((s) => s.trim()));
  return out;
}
const rejection = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e);
// This file's renders get a temp folder of their own, so other renders on the machine are never counted.
const TMP = mkdtempSync(join(realpathSync(tmpdir()), 'pdf-test-'));
const realTmp = process.env.TMPDIR;
const ours = () => execFileSync('ps', ['-axww', '-o', 'pid=,command=']).toString().split('\n').filter((l) => l.includes(`${TMP}/render-`));
const leftovers = () => ours().length;
const profiles = () => readdirSync(TMP).filter((f) => f.startsWith('render-')).length;
const wrap = (b: string) => printDocument(b, 't');

describe.skipIf(skip)('real Chrome renderer', () => {
  let htmlToPdf: Render;
  let listener: http.Server;
  let hits: string[] = [];
  let url = '';
  beforeAll(async () => {
    process.env.TMPDIR = TMP;
    listener = http.createServer((req, res) => { hits.push(req.url ?? ''); res.writeHead(200); res.end('x'); });
    await new Promise<void>((r) => listener.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(listener.address() as { port: number }).port}`;
    ({ htmlToPdf } = await load());
  });
  afterAll(() => {
    listener.close();
    vi.unstubAllEnvs();
    if (realTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = realTmp;
    rmSync(TMP, { recursive: true, force: true });
  });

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

  it.each(['p', 'div', 'blockquote'])('prints numbers under their headings when cells wrap them in <%s>', async (tag) => {
    const view = quoteView([line('a')]);
    const template = TEMPLATE.replace(/<(t[dh])([^>]*)>(\{\{(?:label|item|row)\.(?:quantity|price|amount)\}\})/g, `<$1$2><${tag}>$3</${tag}>`);
    expect(template.split(`<${tag}>{{`)).toHaveLength(6);
    expect(validateQuote(template, view, LOCKED)).toEqual([]);
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await htmlToPdf(wrap(renderQuote(template, view, LOCKED)))), verbosity: 0 }).promise;
    const items = (await (await doc.getPage(1)).getTextContent()).items.flatMap((t) => ('str' in t ? [t] : []));
    const right = (text: string) => { const t = items.find((i) => i.str.trim() === text)!; return t.transform[4] + t.width; };
    // Headings and cells have a few points of different padding.
    expect(Math.abs(right('Qty') - right('1'))).toBeLessThan(3);
    expect(Math.abs(right('Price') - right('$1,300.00'))).toBeLessThan(3);
    await doc.destroy();
  });

  it('prints stacked cells from the left, under a heading on the left', async () => {
    const view = quoteView([line('a')]);
    const table = (block: string, label: string, top: string, below: string) =>
      `<section data-block="${block}"><table><thead><tr><th>{{label.${label}}}</th></tr></thead><tbody><tr data-each="${block}"><td><p>{{${top}}}</p><p>{{${below}}}</p></td></tr></tbody></table></section>`;
    const template = TEMPLATE.replace(ITEMS, table('items', 'quantity', 'item.name', 'item.quantity')).replace(PRICING, table('pricing', 'amount', 'row.label', 'row.amount'));
    expect(validateQuote(template, view, LOCKED)).toEqual([]);
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await htmlToPdf(wrap(renderQuote(template, view, LOCKED)))), verbosity: 0 }).promise;
    const items = (await (await doc.getPage(1)).getTextContent()).items.flatMap((t) => ('str' in t ? [t] : []));
    for (const text of ['Qty', 'Item a', '1', 'Amount', 'Total', '$1,300.00']) expect(items.find((i) => i.str.trim() === text)!.transform[4], text).toBeLessThan(50);
    await doc.destroy();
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

  const print = (body: string, acceptedFor = 'Northwest Regional') => htmlToPdf(printDocument(body, 't', { acceptedFor }));
  const OURS = ['Accepted for Northwest Regional', `Signature: ${'_'.repeat(30)} Date: ${'_'.repeat(12)}`, 'Printed name:'];
  // Line wraps and drawn blanks aside, what a reader reads.
  const read = (s: string) => s.replace(/[\s_]+/g, '');

  it('prints every word of every closing in its order, then our block, the only place to sign', async () => {
    for (const [name, body] of Object.entries(closings)) {
      const pdf = await print(`<div data-block="c">${body}</div>`);
      const items = (await pages(pdf)).flat().map((t) => t.trim()).filter((t) => !/^Page \d+ of \d+$/.test(t));
      expect(items.slice(-3), name).toEqual(OURS);
      const wrote = new DOMParser().parseFromString(body, 'text/html').body.textContent ?? '';
      expect(read(items.slice(0, -3).join('')).replace(/•/g, ''), name).toBe(read(wrote));
      expect(await findQuoteBlanks(pdfjs, pdf), name).not.toBeNull();
    }
  }, 120_000);

  it('prints our block in our own type whatever the body\'s markup and CSS do', async () => {
    const clean = (await findQuoteBlanks(pdfjs, await print('<p>a</p>')))!;
    for (const [name, body] of Object.entries(hostile)) {
      const pdf = await print(body);
      const at = await findQuoteBlanks(pdfjs, pdf);
      expect(at, name).not.toBeNull();
      expect([at!.signature.x, at!.signature.width, at!.signature.height, at!.date.x].map(Math.round), name)
        .toEqual([clean.signature.x, clean.signature.width, clean.signature.height, clean.date.x].map(Math.round));
      const text = (await pages(pdf)).flat().map((t) => t.trim());
      for (const line of OURS) expect(text, name).toContain(line);
    }
    expect(await findQuoteBlanks(pdfjs, await print('<p>a</p>', 'Signature ____'))).not.toBeNull();
  }, 120_000);

  it('prints part numbers with their underscores, and still one place to sign', async () => {
    for (const body of partNumbers) {
      const pdf = await print(body);
      const text = (await pages(pdf)).flat().join(' ');
      for (const [, part] of body.matchAll(/class="f">([^<]*)/g)) expect(text, body).toContain(part);
      expect(await findQuoteBlanks(pdfjs, pdf), body).not.toBeNull();
    }
  }, 60_000);

  it('prints a template that uses our names exactly as one that doesn\'t: numbers, bold, headings and places', async () => {
    const look = async (body: string) => {
      const pdf = await print(body);
      expect(await findQuoteBlanks(pdfjs, pdf)).not.toBeNull();
      const doc = await pdfjs.getDocument({ data: pdf.slice(), verbosity: 0 }).promise;
      const out: string[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        for (const t of (await (await doc.getPage(i)).getTextContent()).items) if ('str' in t && t.str.trim()) out.push([i, t.str, t.fontName.replace(/^g_d\d+_/, ''), ...t.transform.map((n: number) => n.toFixed(1))].join(' '));
      }
      await doc.destroy();
      return out;
    };
    const neutral = await look(clash.neutral);
    expect(neutral.join('\n')).toMatch(/ 1\. [\s\S]* 2\. /);
    for (const [name, body] of Object.entries(clash)) expect(await look(body), name).toEqual(neutral);
  }, 60_000);

  // About 50 lines a page. Each shape is one way for the text above to end close to a page's end.
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `Term ${i}.`);
  const shapes: Record<string, (n: number) => string> = {
    'one paragraph': (n) => `<p>${lines(n).join('<br>')}</p>`,
    'one block that asks not to be split': (n) => `<div style="break-inside:avoid">${lines(n).join('<br>')}</div>`,
    'a block ending in a heading': (n) => `<div>${lines(n).join('<br>')}<h3>Acceptance</h3></div>`,
    'one table row': (n) => `<table><tr><td>${lines(n).join('<br>')}</td></tr></table>`,
    'separate lines': (n) => lines(n).map((l) => `<div>${l}</div>`).join(''),
  };
  for (const [shape, make] of Object.entries(shapes)) {
    it(`keeps our block whole at the ends of pages 1, 2 and 3: ${shape}`, async () => {
      const seen = new Set<string>();
      const lengths = [1, 2, 3].flatMap((page) => Array.from({ length: 13 }, (_, i) => page * 50 - 10 + i));
      const check = async (n: number, pdf: Uint8Array) => {
        const out = await pages(pdf);
        const on = OURS.map((l) => out.flatMap((p, i) => (p.some((t) => t.trim() === l) ? [i] : [])));
        expect(on, `${n} lines`).toEqual([[out.length - 1], [out.length - 1], [out.length - 1]]);
        expect(out.flat().filter((t) => /^Term \d+\.$/.test(t.trim())), `${n} lines`).toHaveLength(n);
        seen.add(`${out.length} pages`);
      };
      while (lengths.length) {
        const some = lengths.splice(0, 4);
        const pdfs = await Promise.all(some.map((n) => print(make(n))));
        for (const [i, n] of some.entries()) await check(n, pdfs[i]); // pdf.js mixes up documents read at the same time
      }
      expect(seen.size).toBeGreaterThanOrEqual(4); // the sweep really crossed all three boundaries
    }, 120_000);
  }

  it('answers 503 when Chrome dies under a render', async () => {
    vi.stubEnv('PDF_RENDER_SECRET', 's3cret');
    await load({ PDF_RENDER_TIMEOUT_MS: '20000', PDF_RENDER_MAX_RSS_MB: '100000' });
    const { POST } = await import('../../../api/render-pdf.ts');
    const body = JSON.stringify({ html: wrap('<div>'.repeat(150000)) }); // busy long enough to be killed
    const pending = POST(new Request('http://x/api/render-pdf', { method: 'POST', body, headers: { 'x-render-secret': 's3cret' } }));
    let pid = 0;
    for (let i = 0; i < 100 && !pid; i++) {
      await new Promise((r) => setTimeout(r, 50));
      pid = Number(ours().find((l) => !l.includes('--type='))?.trim().split(/\s+/)[0] ?? 0);
    }
    expect(pid).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 700)); // past launch, into the document
    process.kill(pid, 'SIGKILL');
    const r = await pending;
    expect([r.status, r.headers.get('retry-after')]).toEqual([503, '2']);
    expect([leftovers(), profiles()]).toEqual([0, 0]);
  }, 30_000);

  it('stops a render that is slow by construction (Timeout) and leaves no Chrome or profile behind', async () => {
    const before = [leftovers(), profiles()];
    const { htmlToPdf: slow } = await load({ PDF_RENDER_TIMEOUT_MS: '1500', PDF_RENDER_MAX_RSS_MB: '100000' });
    const t = Date.now();
    const e = await rejection(slow(wrap('<div>'.repeat(150000))));
    expect(e?.name).toBe('Timeout');
    expect(e?.message).toMatch(/during (load|fit|pdf|fonts|page setup)/);
    expect(Date.now() - t).toBeLessThan(10_000);
    await new Promise((r) => setTimeout(r, 1500));
    expect([leftovers(), profiles()]).toEqual(before);
  }, 60_000);

  it('closes a Chrome that finishes launching after the deadline', async () => {
    const before = [leftovers(), profiles()];
    const { htmlToPdf: late } = await load({ PDF_RENDER_TIMEOUT_MS: '30' });
    const e = await rejection(late(wrap('<p>x</p>')));
    expect(e?.name).toBe('Timeout');
    await new Promise((r) => setTimeout(r, 4500));
    expect([leftovers(), profiles()]).toEqual(before);
  }, 30_000);

  it('gives Chrome none of the function\'s environment', async () => {
    vi.stubEnv('PDF_RENDER_SECRET', 'leakcheck-9d41c7e2');
    const { htmlToPdf: run } = await load({ PDF_RENDER_TIMEOUT_MS: '5000', PDF_RENDER_MAX_RSS_MB: '100000' });
    const pending = rejection(run(wrap('<div>'.repeat(150000)))); // busy long enough to look at
    const flag = process.platform === 'darwin' ? ['-axwwE', '-o', 'command'] : ['eww', '-axo', 'command'];
    let chrome: string[] = [];
    for (let i = 0; i < 20 && !chrome.length; i++) {
      await new Promise((r) => setTimeout(r, 250));
      chrome = execFileSync('ps', flag).toString().split('\n').filter((l) => l.includes(`--user-data-dir=${TMP}/render-`));
    }
    await pending;
    expect(chrome.length).toBeGreaterThan(0);
    expect(chrome.join('\n')).not.toContain('leakcheck-9d41c7e2');
  }, 30_000);

  it('kills the browser even when close() never returns', async () => {
    const child = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' });
    const exited = new Promise<string | null>((r) => child.once('exit', (_c, sig) => r(sig)));
    const { closeBrowser } = (await load()) as unknown as { closeBrowser: (b: unknown) => Promise<void> };
    await closeBrowser({ close: () => new Promise(() => undefined), process: () => child });
    const sig = await Promise.race([exited, new Promise<string>((r) => setTimeout(() => r('still running'), 2000))]);
    if (sig === 'still running') child.kill('SIGKILL');
    expect(sig).toBe('SIGKILL');
  }, 30_000);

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
