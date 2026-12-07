// Serves api/render-pdf.ts on :8787 for local work. Needs puppeteer-core installed and Chrome:
//   PDF_RENDER_SECRET=dev CHROME_PATH=/path/to/chrome-headless-shell node scripts/render-pdf-local.mjs
import http from 'node:http';
import { createServer } from 'vite';

if (/\.app\/Contents\/MacOS/.test(process.env.CHROME_PATH ?? '')) throw new Error('CHROME_PATH is a desktop app; use a headless build such as chrome-headless-shell');
const root = new URL('..', import.meta.url).pathname;
const vite = await createServer({ root, configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { POST } = await vite.ssrLoadModule('/api/render-pdf.ts');

http.createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/api/render-pdf') { res.writeHead(404).end(); return; }
  const r = await POST(new Request(`http://localhost${req.url}`, { method: 'POST', headers: req.headers, body: req, duplex: 'half' }));
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(8787, () => console.log('render-pdf on http://localhost:8787/api/render-pdf'));
