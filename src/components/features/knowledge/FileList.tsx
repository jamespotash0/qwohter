/** An article's files: open one, see whether it's been read, and try again when it hasn't. */

import { useEffect, useState } from 'react';
import { FileText, Loader2, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useKnowledgeWrites } from '@/hooks/queries/useKnowledge';
import { downloadFile, fileState, type FileState, type KnowledgeFile } from '@/services/knowledgeService';
import { message } from './articleTypes';

const NOTE: Record<FileState, string | null> = {
  ready: null,
  reading: 'Reading, so search can find it',
  stalled: "Reading stopped before it finished, so search can't find all of it",
  unsupported: "Search can't read this type of file",
  failed: "Couldn't read all of it",
};
const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export function FileList({ files, canEdit, onOpen }: { files: KnowledgeFile[]; canEdit: boolean; onOpen: (f: KnowledgeFile) => void }) {
  // A stalled read changes nothing in the database, so look again now and then.
  const [, look] = useState(0);
  const reading = files.some((f) => f.status === 'reading');
  useEffect(() => {
    if (!reading) return;
    const t = setInterval(() => look((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [reading]);
  return (
    <ul className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)]">
      {files.map((f) => <Row key={f.id} file={f} canEdit={canEdit} onOpen={() => onOpen(f)} />)}
    </ul>
  );
}

function Row({ file, canEdit, onOpen }: { file: KnowledgeFile; canEdit: boolean; onOpen: () => void }) {
  const { read, refresh } = useKnowledgeWrites(file.organization_id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = busy ? 'reading' : fileState(file);

  async function retry() {
    setBusy(true);
    setError(null);
    try {
      const reading = read(file, await downloadFile(file));
      refresh();
      await reading;
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex items-center gap-4 p-4">
      <FileText className="h-5 w-5 shrink-0 text-[var(--content-muted-text)]" aria-hidden />
      <div className="min-w-0 flex-1 text-sm">
        <button type="button" onClick={onOpen} className="block max-w-full truncate text-left font-medium text-[var(--content-header-text)] hover:underline">{file.filename}</button>
        <p className="flex items-center gap-2 text-[var(--content-muted-text)]">
          {state === 'reading' && <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />}
          {[size(file.size_bytes), NOTE[state]].filter(Boolean).join(' · ')}
        </p>
        {state === 'failed' && file.error && <p className="text-[var(--content-muted-text)]">{file.error}</p>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </div>
      {canEdit && (state === 'failed' || state === 'stalled') && <Button variant="outline" size="sm" onClick={retry}><RotateCw />Retry</Button>}
    </li>
  );
}
