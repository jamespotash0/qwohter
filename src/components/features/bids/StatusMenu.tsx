/** The proposal's status, and behind it: who it was sent to, and marking it won or rejected. */

import { useState } from 'react';
import { CaretDown } from '@phosphor-icons/react';
import { StatusChip } from '@/components/common/backoffice';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useSetBidStatus } from '@/hooks/queries/useBids';
import type { SentLink } from '@/services/sendQuoteService';
import { isEditable } from './documentState';
import { SentLinks } from './SentLinks';

interface Props {
  proposalId: string;
  status: string;
  versions: { id: string; number: number }[];
  currentVersionId: string | null;
  /** Archived ones too: a sent link keeps naming what it offered. */
  variations: { id: string; name: string }[];
  /** What can be won, as the dealer knows them: "1001.1 Kwik-Wall". */
  choices: { id: string; label: string }[];
  currentId?: string;
  onSendAgain: (link: SentLink) => void;
}

const ASK = {
  Won: { action: 'Mark as won', title: 'Mark This Proposal as Won?', text: 'This locks the proposal. Open links can no longer be signed.' },
  Rejected: { action: 'Mark as rejected', title: 'Mark This Proposal as Rejected?', text: 'This locks the proposal. Open links can no longer be signed.' },
} as const;

export function StatusMenu({ proposalId, status, versions, currentVersionId, variations, choices, currentId, onSendAgain }: Props) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<keyof typeof ASK | null>(null);
  const [won, setWon] = useState<string>();
  const save = useSetBidStatus(proposalId);
  const ask = asking && ASK[asking];
  const pick = won ?? choices.find(c => c.id === currentId)?.id ?? choices[0]?.id;

  function start(next: keyof typeof ASK) {
    save.reset();
    setWon(undefined);
    setOpen(false);
    setAsking(next);
  }

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="sm" className="h-10 gap-2 px-2">
            <StatusChip tone={status === 'Won' ? 'success' : status === 'Rejected' ? 'danger' : status === 'Submitted' ? 'info' : 'neutral'}>{status}</StatusChip>
            <CaretDown className="h-4 w-4 text-[var(--content-muted-text)]" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="max-h-[70dvh] w-[26rem] max-w-[calc(100vw-2rem)] overflow-y-auto p-0">
          <SentLinks proposalId={proposalId} status={status} versions={versions} currentVersionId={currentVersionId} variations={variations} onSendAgain={link => { setOpen(false); onSendAgain(link); }} />
          {isEditable(status) && (
            <div className="flex flex-wrap gap-2 border-t border-[var(--line)] px-4 py-4 md:px-6">
              {(['Won', 'Rejected'] as const).map(s => <Button key={s} size="sm" variant="outline" className="h-10" onClick={() => start(s)}>{ASK[s].action}</Button>)}
            </div>
          )}
        </PopoverContent>
      </Popover>
      <AlertDialog open={!!ask} onOpenChange={o => { if (!o && !save.isPending) setAsking(null); }}>
        {ask && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{ask.title}</AlertDialogTitle>
              <AlertDialogDescription>{ask.text}</AlertDialogDescription>
            </AlertDialogHeader>
            {asking === 'Won' && choices.length > 1 && (
              <fieldset className="space-y-2 text-sm text-[var(--content-header-text)]">
                <legend className="mb-2 font-medium">Which variation did they choose?</legend>
                {choices.map(c => (
                  <label key={c.id} className="flex min-h-8 items-center gap-2">
                    <input type="radio" name="won-variation" checked={c.id === pick} onChange={() => setWon(c.id)} className="h-4 w-4 accent-[var(--brand-coral)]" />
                    {c.label}
                  </label>
                ))}
              </fieldset>
            )}
            {save.error && <p role="alert" className="text-sm text-red-600">{save.error.message}</p>}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={save.isPending}>Cancel</AlertDialogCancel>
              {/* Not AlertDialogAction: that closes before the answer is in. */}
              <Button disabled={save.isPending} onClick={() => save.mutate({ status: asking!, wonVariationId: asking === 'Won' ? pick : undefined }, { onSuccess: () => setAsking(null) })}>{ask.action}</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </>
  );
}
