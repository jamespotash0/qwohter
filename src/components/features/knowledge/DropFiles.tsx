/** Files dropped on Knowledge: one article each, with the AI's title and type to confirm before anything is saved. */

import { useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { Suggestion } from '@shared/knowledge/read.ts';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useKnowledgeWrites } from '@/hooks/queries/useKnowledge';
import { fileProblem, suggestArticle } from '@/services/knowledgeService';
import { message } from './articleTypes';
import { TypeFields } from './TypeFields';

// The id is chosen here, so adding again after a failure can't make a second article.
interface Row { id: number; file: File; bad: boolean; draft: (Suggestion & { sectionId: string | null }) | null; error: string | null; articleId: string }

export function DropFiles({ orgId, files, manufacturers, onClose }: { orgId: string; files: File[]; manufacturers: string[]; onClose: () => void }) {
  const [rows, setRows] = useState<Row[]>(() => files.map((file, id) => ({ id, file, bad: !!fileProblem(file), draft: null, error: fileProblem(file), articleId: crypto.randomUUID() })));
  const [saving, setSaving] = useState(false);
  const { save } = useKnowledgeWrites(orgId);
  const patch = (id: number, p: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...p } : r)));

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => { for (const r of rows) if (!r.bad) patch(r.id, { draft: { ...await suggestArticle(orgId, r.file), sectionId: null } }); })();
  }, [orgId, rows]);

  async function addAll() {
    setSaving(true);
    let left = rows.length;
    for (const r of rows) {
      if (r.bad) continue;
      if (!r.draft?.title.trim()) { patch(r.id, { error: 'Give the article a title.' }); continue; }
      try {
        const errors = await save(r.articleId, { ...r.draft, body: null, bodyText: '' }, [r.file]);
        if (errors.length) { patch(r.id, { error: `The article was added, but its file didn't upload. ${errors.join(' ')}` }); continue; }
        setRows((all) => all.filter((x) => x.id !== r.id));
        left--;
      } catch (e) {
        patch(r.id, { error: message(e) });
      }
    }
    setSaving(false);
    if (!left) onClose();
  }

  const good = rows.filter((r) => !r.bad);
  const loading = good.some((r) => !r.draft);
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      {/* Otherwise "Leave out" gets focus first. */}
      <DialogContent className="flex max-h-[85dvh] max-w-2xl flex-col" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Add to Knowledge</DialogTitle>
          <DialogDescription>Each file becomes an article. Check the details, then add {rows.length === 1 ? 'it' : 'them'}.</DialogDescription>
        </DialogHeader>
        <ul className="-mx-6 min-h-0 flex-1 divide-y divide-[var(--line)] overflow-y-auto px-6">
          {rows.map((r) => (
            <li key={r.id} className="space-y-4 py-4">
              <div className="flex items-center gap-2 text-sm text-[var(--content-muted-text)]">
                {!r.draft && !r.bad && <Loader2 className="h-4 w-4 shrink-0 animate-spin" />}
                <span className="min-w-0 flex-1 truncate">{r.file.name}</span>
                <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Leave out ${r.file.name}`} disabled={saving} onClick={() => (rows.length === 1 ? onClose() : setRows((all) => all.filter((x) => x.id !== r.id)))}><X /></Button>
              </div>
              {r.draft && (
                <>
                  <Input aria-label="Title" value={r.draft.title} onChange={(e) => patch(r.id, { draft: { ...r.draft!, title: e.target.value }, error: null })} />
                  <TypeFields orgId={orgId} value={r.draft} manufacturers={manufacturers} onChange={(v) => patch(r.id, { draft: { ...r.draft!, ...v } })} />
                </>
              )}
              <InlineError message={r.error} />
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" size="sm" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={saving || loading || !good.length} onClick={addAll}>{saving ? 'Adding…' : good.length > 1 ? `Add ${good.length} Articles` : 'Add Article'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
