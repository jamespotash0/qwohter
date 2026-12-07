/** One file, opened at a page. PDFs are drawn here because the site's security policy blocks embedded ones. */

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { downloadFile, fetchPages, type KnowledgeFile } from '@/services/knowledgeService';
import { message } from './articleTypes';

const muted = 'p-6 text-sm text-[var(--content-muted-text)]';

export function FileViewer({ file, page: asked, onPage, onClose }: { file: KnowledgeFile; page: number; onPage: (n: number) => void; onClose: () => void }) {
  const [blob, setBlob] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  // A link can name a page the file doesn't have.
  const page = count ? Math.min(asked, count) : asked;
  useEffect(() => {
    let gone = false;
    downloadFile(file).then((b) => { if (!gone) setBlob(b); }, (e) => { if (!gone) setError(message(e)); });
    return () => { gone = true; };
    // The row refreshes while it's being read; the file itself never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id]);

  function save() {
    const url = URL.createObjectURL(blob!);
    Object.assign(document.createElement('a'), { href: url, download: file.filename }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const isPdf = /\.pdf$/i.test(file.filename);
  const isImage = /\.(png|jpe?g|webp|gif)$/i.test(file.filename);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="flex h-[92dvh] max-w-5xl flex-col gap-0 p-0"
        onKeyDown={(e) => { if (e.key === 'ArrowRight' && page < count) onPage(page + 1); if (e.key === 'ArrowLeft' && page > 1) onPage(page - 1); }}>
        <DialogHeader className="flex-row items-center gap-2 space-y-0 border-b border-[var(--line)] py-2 pl-6 pr-14">
          <DialogTitle className="min-w-0 flex-1 truncate text-sm font-medium">{file.filename}</DialogTitle>
          <DialogDescription className="sr-only">File preview</DialogDescription>
          {count > 1 && (
            <div className="flex items-center text-sm tabular-nums">
              <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft /></Button>
              {page} of {count}
              <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Next page" disabled={page >= count} onClick={() => onPage(page + 1)}><ChevronRight /></Button>
            </div>
          )}
          <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Download" disabled={!blob} onClick={save}><Download /></Button>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto bg-[var(--sidebar-nav-bg-hover)]">
          <InlineError message={error} className="p-6" />
          {!error && isPdf && (blob ? <PdfPage blob={blob} page={page} onCount={setCount} /> : <p className={muted}>Opening…</p>)}
          {!error && isImage && (blob ? <Picture blob={blob} name={file.filename} /> : <p className={muted}>Opening…</p>)}
          {!isPdf && !isImage && <SavedText file={file} page={page} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PdfPage({ blob, page, onCount }: { blob: File; page: number; onCount: (n: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let doc: PDFDocumentProxy | undefined;
    let gone = false;
    (async () => {
      const { openPdf } = await import('@/lib/knowledge/pdf');
      doc = await openPdf(new Uint8Array(await blob.arrayBuffer()));
      if (gone) return void doc.loadingTask.destroy();
      setPdf(doc);
      onCount(doc.numPages);
    })().catch((e) => { if (!gone) setError(message(e)); });
    return () => { gone = true; void doc?.loadingTask.destroy(); };
  }, [blob, onCount]);

  useEffect(() => {
    if (!pdf) return;
    let gone = false;
    let stop = () => {};
    (async () => {
      const p = await pdf.getPage(Math.min(Math.max(1, page), pdf.numPages));
      if (gone || !canvas.current || !box.current) return;
      const width = Math.min(box.current.clientWidth - 32, 960);
      const ratio = window.devicePixelRatio || 1;
      const viewport = p.getViewport({ scale: (width / p.getViewport({ scale: 1 }).width) * ratio });
      Object.assign(canvas.current, { width: viewport.width, height: viewport.height });
      canvas.current.style.width = `${width}px`;
      box.current.parentElement?.scrollTo(0, 0);
      const task = p.render({ canvas: canvas.current, viewport });
      stop = () => task.cancel();
      await task.promise;
      setError(null);
    })().catch((e) => { if (!gone) setError(message(e)); });
    return () => { gone = true; stop(); };
  }, [pdf, page]);

  return (
    <div ref={box} className="p-4">
      <InlineError message={error} />
      {!pdf && !error && <p className="text-sm text-[var(--content-muted-text)]">Opening…</p>}
      <canvas ref={canvas} role="img" aria-label={`Page ${page}`} className="mx-auto bg-white shadow-sm" hidden={!pdf} />
    </div>
  );
}

function Picture({ blob, name }: { blob: File; name: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url ? <img src={url} alt={name} className="mx-auto max-w-full p-4" /> : null;
}

/** Word, Excel and text files: what was read from them, at the right sheet. */
function SavedText({ file, page }: { file: KnowledgeFile; page: number }) {
  const { data, error } = useQuery({ queryKey: ['knowledge', file.organization_id, 'pages', file.id, file.status], queryFn: () => fetchPages(file.id) });
  const at = useRef<HTMLElement>(null);
  useEffect(() => { at.current?.scrollIntoView?.({ block: 'start' }); }, [data, page]);
  if (error) return <InlineError message={message(error)} className="p-6" />;
  if (!data) return <p className={muted}>Opening…</p>;
  if (!data.length) return <p className={muted}>There's no preview for this file. Download it to open it.</p>;
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      {data.map((p) => (
        <section key={p.page} ref={p.page === page ? at : undefined} className="rounded-lg bg-[var(--content-bg)] p-6 text-sm">
          {p.label && <h3 className="mb-2 font-semibold">{p.label}</h3>}
          <p className="whitespace-pre-wrap break-words">{p.text}</p>
        </section>
      ))}
    </div>
  );
}
