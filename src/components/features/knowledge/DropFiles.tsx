/** Files dropped on Knowledge: one article each, with the AI's title and type to confirm before anything is saved. */

import { useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { Suggestion } from '@shared/knowledge/read.ts';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useKnowledgeWrites } from '@/hooks/queries/useKnowledge';
import { suggestArticle } from '@/services/knowledgeService';
import { message } from './articleTypes';
import { TypeFields } from './TypeFields';

interface Row { id: number; file: File; draft: Suggestion | null; error: string | null }

export function DropFiles({ orgId, files, manufacturers, onClose }: { orgId: string; files: File[]; manufacturers: string[]; onClose: () => void }) {
  const [rows, setRows] = useState<Row[]>(() => files.map((file, id) => ({ id, file, draft: null, error: null })));
  const [saving, setSaving] = useState(false);
  const { save } = useKnowledgeWrites(orgId);
  const patch = (id: number, p: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...p } : r)));

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => { for (const r of rows) patch(r.id, { draft: await suggestArticle(orgId, r.file) }); })();
  }, [orgId, rows]);

  async function addAll() {
    setSaving(true);
    let left = rows.length;
    for (const r of rows) {
      if (!r.draft?.title.trim()) { patch(r.id, { error: 'Give the article a title.' }); continue; }
      try {
        const { errors } = await save(null, { ...r.draft, body: null, bodyText: '' }, [r.file]);
        // The article exists by now, so it leaves the list; its page says what the file needs.
        if (errors.length) throw new Error(`The article was added, but not its file. ${errors.join(' ')} Open the article to attach it again.`);
        setRows((all) => all.filter((x) => x.id !== r.id));
        left--;
      } catch (e) {
        patch(r.id, { error: message(e) });
      }
    }
    setSaving(false);
    if (!left) onClose();
  }

  const loading = rows.some((r) => !r.draft);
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
                {!r.draft && <Loader2 className="h-4 w-4 shrink-0 animate-spin" />}
                <span className="min-w-0 flex-1 truncate">{r.file.name}</span>
                <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Leave out ${r.file.name}`} disabled={saving} onClick={() => (rows.length === 1 ? onClose() : setRows((all) => all.filter((x) => x.id !== r.id)))}><X /></Button>
              </div>
              {r.draft && (
                <>
                  <Input aria-label="Title" value={r.draft.title} onChange={(e) => patch(r.id, { draft: { ...r.draft!, title: e.target.value }, error: null })} />
                  <TypeFields value={r.draft} manufacturers={manufacturers} onChange={(v) => patch(r.id, { draft: { ...r.draft!, ...v } })} />
                </>
              )}
              <InlineError message={r.error} />
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" size="sm" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={saving || loading} onClick={addAll}>{saving ? 'Adding…' : rows.length === 1 ? 'Add Article' : `Add ${rows.length} Articles`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
