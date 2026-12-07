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

// Browsers cap canvas memory, so it's freed as soon as it's been read.
const free = (canvas: HTMLCanvasElement) => { canvas.width = canvas.height = 0; };
function jpeg(canvas: HTMLCanvasElement): string {
  const url = canvas.toDataURL('image/jpeg', 0.85);
  free(canvas);
  return url.slice(url.indexOf(',') + 1);
}

async function drawPage(page: PDFPageProxy, edge: number): Promise<HTMLCanvasElement> {
  const { width, height } = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: edge / Math.max(width, height) });
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) });
  await page.render({ canvas, viewport }).promise;
  return canvas;
}

async function drawImage(file: File, edge: number): Promise<HTMLCanvasElement> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, edge / Math.max(image.width, image.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(image.width * scale), height: Math.ceil(image.height * scale) });
  const ctx = canvas.getContext('2d')!;
  // JPEG has no transparency; clear pixels would turn black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas;
}

/** The page as a base64 JPEG. */
export const pageJpeg = async (page: PDFPageProxy) => jpeg(await drawPage(page, MAX_EDGE));
/** An image file as a base64 JPEG, no larger than needed. */
export const imageJpeg = async (file: File) => jpeg(await drawImage(file, MAX_EDGE));

/** A card-sized picture of a PDF's first page or an image; null for other types. */
export async function firstPageJpeg(file: File): Promise<Blob | null> {
  const isPdf = /\.pdf$/i.test(file.name);
  if (!isPdf && !/\.(png|jpe?g|webp|gif)$/i.test(file.name)) return null;
  let canvas: HTMLCanvasElement;
  if (isPdf) {
    const pdf = await openPdf(new Uint8Array(await file.arrayBuffer()));
    try { canvas = await drawPage(await pdf.getPage(1), 640); } finally { await pdf.loadingTask.destroy(); }
  } else canvas = await drawImage(file, 640);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.8));
  free(canvas);
  return blob;
}
