/** Revising a won proposal: starting a change order, and the bar that approves or discards it. */

import { useState } from 'react';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { InlineError } from '@/components/common/InlineError';
import { useFinishChangeOrder, useStartChangeOrder } from '@/hooks/queries/useBids';
import type { OpenChangeOrder } from '@/services/bidsService';
import { fmtCents } from '@shared/bid/money.ts';

export function StartChangeOrder({ proposalId, open, onClose }: { proposalId: string; open: boolean; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [requestedBy, setRequestedBy] = useState('');
  const start = useStartChangeOrder(proposalId);
  const close = () => { if (start.isPending) return; start.reset(); setTitle(''); setRequestedBy(''); onClose(); };
  return (
    <Dialog open={open} onOpenChange={o => { if (!o) close(); }}>
      <DialogContent className="max-w-md">
        <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (title.trim()) start.mutate({ title, requestedBy }, { onSuccess: close }); }}>
          <DialogHeader>
            <DialogTitle>Start a Change Order</DialogTitle>
            <DialogDescription>You can then reprice and reword this proposal. The price that was won stays in force until you approve the change.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="co-title">What's changing?</Label>
            <Input id="co-title" value={title} onChange={e => setTitle(e.target.value)} placeholder="Add a pass door to the east wall" maxLength={200} autoFocus />
          </div>
          <div className="space-y-2">
            <Label htmlFor="co-by">Who asked for it? (optional)</Label>
            <Input id="co-by" value={requestedBy} onChange={e => setRequestedBy(e.target.value)} maxLength={120} />
          </div>
          <InlineError message={start.error?.message} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button type="submit" disabled={!title.trim() || start.isPending}>Start</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface BarProps {
  changeOrder: OpenChangeOrder;
  /** The version on screen, and the won variation's price then and now. */
  versionId: string | null;
  wasCents: number | undefined;
  nowCents: number | undefined;
  /** Line edits no version has yet; approving would leave them out. */
  unapplied: boolean;
}

export function ChangeOrderBar({ changeOrder: co, versionId, wasCents, nowCents, unapplied }: BarProps) {
  const [asking, setAsking] = useState<'approve' | 'discard' | null>(null);
  const finish = useFinishChangeOrder();
  const revised = versionId !== co.from_version_id;
  const why = unapplied ? "Some line changes aren't in the price yet. Apply a price in the chat first." : revised ? null : 'Apply the new price in the chat, then approve it here.';
  const delta = wasCents !== undefined && nowCents !== undefined ? nowCents - wasCents : undefined;
  const ask = (a: 'approve' | 'discard') => { finish.reset(); setAsking(a); };
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[var(--line)] bg-[var(--accent-cream)] px-4 py-2 text-sm">
      <p className="min-w-0 break-words text-[var(--content-header-text)]">
        <span className="font-medium">Change order: {co.title}</span>{' '}
        <span className="tabular-nums text-[var(--content-muted-text)]">{why ?? (delta !== undefined && `${fmtCents(wasCents!)} to ${fmtCents(nowCents!)} (${delta > 0 ? '+' : ''}${fmtCents(delta)})`)}</span>
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" className="h-10" onClick={() => ask('discard')}>Discard</Button>
        <Button size="sm" className="h-10" disabled={!!why} onClick={() => ask('approve')}>Approve</Button>
      </div>
      <AlertDialog open={!!asking} onOpenChange={o => { if (!o && !finish.isPending) setAsking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asking === 'approve' ? 'Approve This Change Order?' : 'Discard This Change Order?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {asking === 'approve'
                ? `Do this once your customer has agreed. ${nowCents === undefined ? 'The new price' : fmtCents(nowCents)} becomes the contract price, and the proposal locks again.`
                : 'The proposal goes back to the version that was won, and locks again. The discarded price stays in the version list.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <InlineError message={finish.error?.message} />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={finish.isPending}>Cancel</AlertDialogCancel>
            {/* Not AlertDialogAction: that closes before the answer is in. */}
            <Button disabled={finish.isPending} onClick={() => finish.mutate({ id: co.id, approved: asking === 'approve', versionId }, { onSuccess: () => setAsking(null) })}>{asking === 'approve' ? 'Approve' : 'Discard'}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
