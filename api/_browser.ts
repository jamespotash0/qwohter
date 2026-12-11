// Headless Chrome, locked down. Imported lazily by render-pdf.ts so tests run without puppeteer installed.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer, { type Browser } from 'puppeteer-core';
import chromium from '@sparticuz/chromium';
import { FONT_CSS } from './_fonts.js';
import { WORD_FONTS } from './_word-fonts.js';
import { extractOnce, watchMemory } from './_guard.js';

const TIMEOUT_MS = Number(process.env.PDF_RENDER_TIMEOUT_MS) || 30_000;
const MAX_RSS_KB = (Number(process.env.PDF_RENDER_MAX_RSS_MB) || 1400) * 1024;
const MAX_PAGES = 60;

/** Open Sans, plus each Word font the document names: they're large, so only the ones it uses. */
export const fontCss = (html: string): string =>
  FONT_CSS + Object.entries(WORD_FONTS).filter(([name]) => html.toLowerCase().includes(name.toLowerCase())).map(([, css]) => css).join('');

/** The document can't be printed as written; the message says why and goes back to the caller (422). */
export class Unrenderable extends Error { name = 'Unrenderable'; }
class Timeout extends Error { name = 'Timeout'; }
/** Chrome went away mid-render; the same document may well print on a second try (503 upstream). */
class Interrupted extends Error { name = 'Interrupted'; }

const extract = extractOnce(tmpdir(), ['chromium', 'fonts', 'al2023', 'libEGL.so', 'libGLESv2.so', 'libvk_swiftshader.so', 'libvulkan.so.1', 'vk_swiftshader_icd.json'],
  async () => ({ path: await chromium.executablePath(), args: chromium.args }));

// Chrome gets only what it needs; the function's own secrets stay out of its environment.
const ENV_KEYS = ['PATH', 'HOME', 'TMPDIR', 'LANG', 'LC_ALL', 'TZ', 'LD_LIBRARY_PATH', 'FONTCONFIG_PATH', 'FONTCONFIG_FILE', 'XDG_RUNTIME_DIR'];
const chromeEnv = () => Object.fromEntries(ENV_KEYS.flatMap((k) => (process.env[k] === undefined ? [] : [[k, process.env[k]]]))) as Record<string, string>;

const killTree = (browser: Browser) => {
  const pid = browser.process()?.pid;
  // Chrome leads its own process group (puppeteer launches it detached); killing the group takes the renderers too.
  try { if (pid) process.kill(-pid, 'SIGKILL'); } catch { /* already gone */ }
  browser.process()?.kill('SIGKILL');
};

// Chrome may still be writing for a moment after it is killed, so retry, and never let cleanup mask the real error.
const removeProfile = (dir: string) => {
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* left for the OS temp cleaner */ }
};

export const closeBrowser = async (browser: Browser) => {
  // close() can hang on a wedged page, so the tree is killed whatever happens.
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]).catch(() => undefined);
  killTree(browser);
};

// Runs inside the page (JavaScript is off for the page's own scripts; this is ours, through the debugger).
// Widths are the printable 7.3in at 96 dpi. Returns a message when the layout can't be made to fit.
const FIT = `(() => {
  const AVAIL = 700.8, MIN_PX = 8.67;
  for (const img of document.images) {
    if (img.complete && !img.naturalWidth && !img.src.startsWith('data:image/svg')) img.style.display = 'none';
  }
  for (const t of document.querySelectorAll('table')) {
    if (t.parentElement && t.parentElement.closest('table')) continue;
    const r = t.getBoundingClientRect();
    if (r.right <= AVAIL + 0.5) continue;
    const z = Math.max(0.01, (AVAIL - Math.max(r.left, 0)) / r.width);
    t.style.zoom = String(z);
    let smallest = Infinity;
    for (const c of t.querySelectorAll('td, th')) smallest = Math.min(smallest, parseFloat(getComputedStyle(c).fontSize) || 16);
    if (smallest * z < MIN_PX) return 'A table is too wide for the page and would print too small to read. Split it or remove columns.';
  }
  const clips = new Map();
  const clipper = (el) => {
    if (clips.has(el)) return clips.get(el);
    const s = getComputedStyle(el);
    const v = (s.overflowX !== 'visible' || s.overflowY !== 'visible') && el !== document.body && el !== document.documentElement ? el : null;
    clips.set(el, v);
    return v;
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    const el = n.parentElement;
    if (!el || getComputedStyle(el).visibility === 'hidden' || el.closest('[hidden]')) continue;
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    if (r.right > AVAIL + 1 || r.left < -1) return 'Some text runs past the edge of the page. Shorten the long line or make the layout narrower.';
    for (let a = el; a; a = a.parentElement) {
      const c = clipper(a);
      if (!c) continue;
      const cr = c.getBoundingClientRect();
      if (r.bottom > cr.bottom + 1 || r.right > cr.right + 1) return 'Some text would be hidden by a fixed-size box. Remove the height or overflow setting.';
    }
  }
  for (const img of document.images) {
    if (getComputedStyle(img).display === 'none') continue;
    if (img.getBoundingClientRect().right > AVAIL + 1) return 'An image runs past the edge of the page.';
  }
  return '';
})()`;

export async function htmlToPdf(html: string): Promise<Uint8Array> {
  let browser: Browser | undefined;
  let aborted: Error | undefined;
  let stopWatch: (() => void) | undefined;
  let timer: NodeJS.Timeout | undefined;
  let stage = 'start'; // named in the timeout error, so a hang says where
  const profile = mkdtempSync(join(tmpdir(), 'render-'));

  // The deadline covers launch too; a launch that finishes after it is closed straight away.
  const work = (async () => {
    let executablePath = process.env.CHROME_PATH;
    let args: string[] = [];
    if (!executablePath) ({ path: executablePath, args } = await extract());
    stage = 'launch';
    const launched = await puppeteer.launch({
      executablePath,
      headless: true,
      userDataDir: profile,
      env: chromeEnv(),
      args: [...args, '--no-sandbox', '--disable-extensions', '--disable-background-networking', '--disable-gpu', '--disable-dev-shm-usage', '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=127.0.0.1:9'],
    });
    browser = launched;
    if (aborted) { await closeBrowser(launched); removeProfile(profile); throw aborted; }
    const pid = launched.process()?.pid;
    if (pid) stopWatch = watchMemory(pid, MAX_RSS_KB, () => { aborted = new Unrenderable('This document is too complex to render.'); killTree(launched); });
    stage = 'page setup';
    const context = await launched.createBrowserContext();
    const page = await context.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setViewport({ width: 701, height: 1000 });
    await page.emulateMediaType('print');
    await page.setRequestInterception(true);
    page.on('request', (req) => { if (req.url().startsWith('data:')) void req.continue(); else void req.abort('blockedbyclient'); });
    const fonts = fontCss(html);
    const doc = html.includes('<head>') ? html.replace('<head>', `<head><style>${fonts}</style>`) : `<style>${fonts}</style>${html}`;
    stage = 'load';
    await page.setContent(doc, { waitUntil: 'load' });
    stage = 'fonts';
    await page.evaluate('document.fonts.ready.then(() => 0)');
    stage = 'fit';
    const problem = await page.evaluate(FIT);
    if (problem) throw new Unrenderable(String(problem));
    stage = 'pdf';
    // One page past the limit is enough to know it is too long.
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, pageRanges: `1-${MAX_PAGES + 1}` });
    if ((Buffer.from(pdf).toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length > MAX_PAGES) {
      throw new Unrenderable(`This document is longer than ${MAX_PAGES} pages.`);
    }
    return pdf;
  })();
  work.catch(() => undefined); // a failure after the deadline must not surface as unhandled

  try {
    const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => { aborted = new Timeout(`Render timed out during ${stage}`); reject(aborted); }, TIMEOUT_MS); });
    try {
      return await Promise.race([work, limit]);
    } catch (e) {
      if (aborted) throw aborted; // a killed browser reports a protocol error; the reason it was killed is the useful one
      // Chrome dying under an ordinary render is ours to retry, not the document's fault.
      if (e instanceof Error && /^(ProtocolError|TargetCloseError)$/.test(e.name)) throw new Interrupted('The renderer was interrupted. Try again.');
      throw e;
    }
  } finally {
    clearTimeout(timer);
    stopWatch?.();
    if (browser) await closeBrowser(browser);
    removeProfile(profile);
  }
}
