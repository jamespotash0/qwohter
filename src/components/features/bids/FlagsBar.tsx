/** What blocks sending, with "Accept difference" on document flags. */

import { useState } from 'react';
import { Warning } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useAcceptDifference } from '@/hooks/queries/useBids';
import { bidBlockers } from '@shared/bid/flags.ts';
import { checkOf, docName, type BidDocument, type BidLine } from '@/services/bidsService';
import type { LineStatus } from '@shared/bid/types.ts';

interface Props {
  bidId: string;
  documents: BidDocument[];
  lines: BidLine[];
  fileNames: Record<string, string>;
}

export function FlagsBar({ bidId, documents, lines, fileNames }: Props) {
  const accept = useAcceptDifference(bidId);
  const [target, setTarget] = useState<BidDocument | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const checked = documents.flatMap(d => {
    const c = checkOf(d);
    return c ? [{ d, name: docName(d, fileNames), check_result: c }] : [];
  });
  const lineMsgs = bidBlockers([], lines.map(l => ({ status: l.status as LineStatus })));
  const docMsgs = checked.map(x => ({ doc: x.d, msgs: bidBlockers([x], []) })).filter(x => x.msgs.length);
  if (!docMsgs.length && !lineMsgs.length) return null;

  async function submit() {
    if (!target) return;
    if (!reason.trim()) return setError('Give a reason.');
    try {
      await accept.mutateAsync({ documentId: target.id, reason: reason.trim() });
      setTarget(null);
      setReason('');
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not accept.');
    }
  }

  return (
    <div className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-950/30">
      {docMsgs.map(({ doc, msgs }) => (
        <div key={doc.id} className="space-y-1">
          {msgs.map((m, i) => (
            <div key={`${doc.id}-${i}`} className="flex items-center gap-2">
              <Warning className="h-4 w-4 shrink-0 text-amber-600" />
              {m}
            </div>
          ))}
          <Button size="sm" variant="outline" onClick={() => { setTarget(doc); setError(null); }}>Accept difference</Button>
        </div>
      ))}
      {lineMsgs.map(m => (
        <div key={m} className="flex items-center gap-2">
          <Warning className="h-4 w-4 shrink-0 text-amber-600" />
          {m}
        </div>
      ))}
      <Dialog open={!!target} onOpenChange={o => !o && setTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Accept the difference</DialogTitle></DialogHeader>
          <Input placeholder="Why is this fine?" value={reason} onChange={e => setReason(e.target.value)} />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setTarget(null)}>Cancel</Button>
            <Button onClick={submit} disabled={accept.isPending}>Accept</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
