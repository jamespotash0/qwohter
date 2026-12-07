/** pdf.js for Knowledge, and pictures of pages for transcribing scans. */

import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
// Bundled from the package: pdf.js refuses a worker from another version.
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import jbig2 from 'pdfjs-dist/wasm/jbig2.wasm?url';
import openjpeg from 'pdfjs-dist/wasm/openjpeg.wasm?url';
import qcms from 'pdfjs-dist/wasm/qcms_bg.wasm?url';

const WASM: Record<string, string> = { 'jbig2.wasm': jbig2, 'openjpeg.wasm': openjpeg, 'qcms_bg.wasm': qcms };

// Scanners save JBIG2 and JPEG 2000, which pdf.js decodes with these. The build renames them, so a folder URL won't do.
class WasmFactory {
  async fetch({ filename }: { filename: string }) {
    const url = WASM[filename];
    if (!url) throw new Error(`No ${filename}`);
    return new Uint8Array(await (await fetch(url)).arrayBuffer());
  }
}

export function openPdf(data: Uint8Array): Promise<PDFDocumentProxy> {
  // Set here, not on import: pdfExtractor sets its own.
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs.getDocument({ data, WasmFactory, useWorkerFetch: false, verbosity: 0 }).promise;
}

// Claude sees nothing sharper than this on the long edge.
const MAX_EDGE = 1568;

function jpeg(canvas: HTMLCanvasElement): string {
  const url = canvas.toDataURL('image/jpeg', 0.85);
  // Browsers cap canvas memory; free it now.
  canvas.width = canvas.height = 0;
  return url.slice(url.indexOf(',') + 1);
}

/** The page as a base64 JPEG. */
export async function pageJpeg(page: PDFPageProxy): Promise<string> {
  const { width, height } = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: MAX_EDGE / Math.max(width, height) });
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) });
  await page.render({ canvas, viewport }).promise;
  return jpeg(canvas);
}

/** An image file as a base64 JPEG, no larger than needed. */
export async function imageJpeg(file: File): Promise<string> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(image.width * scale), height: Math.ceil(image.height * scale) });
  const ctx = canvas.getContext('2d')!;
  // JPEG has no transparency; clear pixels would turn black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return jpeg(canvas);
}
