// Headless Chrome, locked down. Imported lazily by render-pdf.ts so tests run without puppeteer installed.
import puppeteer, { type Browser } from 'puppeteer-core';
import chromium from '@sparticuz/chromium';
import { FONT_CSS } from './_fonts.js';

const TIMEOUT_MS = Number(process.env.PDF_RENDER_TIMEOUT_MS) || 30_000;

class Timeout extends Error { name = 'Timeout'; }

const closeBrowser = async (browser: Browser) => {
  // close() can hang on a wedged page, so kill the process regardless.
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]).catch(() => undefined);
  browser.process()?.kill('SIGKILL');
};

export async function htmlToPdf(html: string): Promise<Uint8Array> {
  let browser: Browser | undefined;
  let timedOut = false;
  let timer: NodeJS.Timeout | undefined;

  // The deadline covers launch too; a launch that finishes after it is closed straight away.
  const work = (async () => {
    let executablePath = process.env.CHROME_PATH;
    let args: string[] = [];
    if (!executablePath) {
      executablePath = await chromium.executablePath();
      args = chromium.args;
    }
    const launched = await puppeteer.launch({
      executablePath,
      headless: true,
      args: [...args, '--no-sandbox', '--disable-extensions', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=127.0.0.1:9'],
      ...(process.env.CHROME_PROFILE_DIR ? { userDataDir: process.env.CHROME_PROFILE_DIR } : {}),
    });
    browser = launched;
    if (timedOut) { await closeBrowser(launched); throw new Timeout(); }
    const context = await launched.createBrowserContext();
    const page = await context.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on('request', (req) => { if (req.url().startsWith('data:')) void req.continue(); else void req.abort('blockedbyclient'); });
    const doc = html.includes('<head>') ? html.replace('<head>', `<head><style>${FONT_CSS}</style>`) : `<style>${FONT_CSS}</style>${html}`;
    await page.setContent(doc, { waitUntil: 'load' });
    await page.evaluateHandle('document.fonts.ready').catch(() => undefined);
    return page.pdf({ preferCSSPageSize: true, printBackground: true });
  })();
  work.catch(() => undefined); // a failure after the deadline must not surface as unhandled

  try {
    const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => { timedOut = true; reject(new Timeout()); }, TIMEOUT_MS); });
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
    if (browser) await closeBrowser(browser);
  }
}
