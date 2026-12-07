/** Names a new section, or renames one. */

import { useState } from 'react';
import { InlineError } from '@/components/common/InlineError';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useKnowledgeWrites } from '@/hooks/queries/useKnowledge';
import { createSection, renameSection, type KnowledgeSection } from '@/services/knowledgeService';
import { message } from './articleTypes';

interface Props { orgId: string; section?: KnowledgeSection; onClose: () => void; onAdded?: (s: KnowledgeSection) => void }

export function SectionDialog({ orgId, section, onClose, onAdded }: Props) {
  const { refresh } = useKnowledgeWrites(orgId);
  const [name, setName] = useState(section?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const title = section ? 'Rename Section' : 'Add Section';

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (section) await renameSection(section.id, name);
      const added = section ? null : await createSection(orgId, name);
      await refresh();
      if (added) onAdded?.(added);
      onClose();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void submit(); }}>
          <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription className="sr-only">Sections group the articles on the Knowledge page</DialogDescription></DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="k-section">Name</Label>
            <Input id="k-section" autoFocus maxLength={60} placeholder="Warranty, Night work, Vendors…" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <InlineError message={error} />
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={onClose}>Cancel</Button>
            <Button type="submit" size="sm" disabled={busy || !name.trim()}>{section ? 'Rename' : 'Add Section'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
