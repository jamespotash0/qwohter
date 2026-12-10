/** Offers a preference from a document edit as a rule for every proposal. Nothing is saved until the dealer says so. */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Notebook } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { ActionFrame } from '@/components/features/assistant/ActionFrame';
import { useUser } from '@/auth';
import { useKnowledgeAccess } from '@/hooks/queries/useKnowledge';
import { bidKeys } from '@/hooks/queries/useBids';
import { cancelActivity } from '@/services/aiActivityService';
import { rememberRule } from '@/services/proposalSetupService';
import type { WordingEntry } from '@/services/bidsService';

const STYLE = '/knowledge/proposal-style';
const muted = 'text-sm text-[var(--content-muted-text)]';

export function RememberCard({ bidId, entry }: { bidId: string; entry: WordingEntry }) {
  const qc = useQueryClient();
  const user = useUser();
  const { orgId, canEdit } = useKnowledgeAccess();
  const rule = entry.rule!;
  const [text, setText] = useState(rule.text);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (rule.state === 'cancelled') return null;
  if (rule.state === 'done') {
    return <p className={muted}>Added to your <Link to={STYLE} className="underline underline-offset-2">proposal style</Link>, so every proposal follows it from now on.</p>;
  }
  // Only the person who asked can decide, and only owners and admins change the style.
  const mine = !!user && user.id === entry.userId;

  const refresh = () => qc.invalidateQueries({ queryKey: bidKeys.detail(bidId), exact: true });
  async function save() {
    if (!orgId || !text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await rememberRule(rule.id, text, orgId);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't save. Try again?");
    } finally {
      setBusy(false);
    }
  }
  async function dismiss() {
    setBusy(true);
    await cancelActivity(rule.id).catch(() => undefined);
    await refresh();
    setBusy(false);
  }

  return (
    <ActionFrame icon={Notebook} summary="Do this on every proposal?">
      {editing
        ? <Textarea value={text} onChange={e => setText(e.target.value)} rows={3} aria-label="Rule for every proposal" />
        : <p className="text-sm text-[var(--content-header-text)]">{text}</p>}
      {mine && canEdit ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={save} disabled={busy || !text.trim()}>{busy ? 'Saving…' : 'Save to my style'}</Button>
          {!editing && <Button size="sm" variant="outline" onClick={() => setEditing(true)} disabled={busy}>Edit</Button>}
          <Button size="sm" variant="ghost" onClick={dismiss} disabled={busy}>Just this one</Button>
        </div>
      ) : (
        <p className={`mt-3 ${muted}`}>An owner or admin can add this in <Link to={STYLE} className="underline underline-offset-2">Proposal Style</Link>.</p>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </ActionFrame>
  );
}
