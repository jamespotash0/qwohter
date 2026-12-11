/** The proposal's status as a dropdown: On-Hold, Won or Rejected. Sending sets Submitted, so it isn't a choice here. */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CaretDown } from '@phosphor-icons/react';
import { StatusChip } from '@/components/common/backoffice';
import { PROPOSAL_STATUS_TONES, StatusOption } from '@/components/features/proposals/table/components/ProposalStatusMenu';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/sonner';
import { useSetBidStatus } from '@/hooks/queries/useBids';
import { useSentLinks } from '@/hooks/queries/useSentLinks';
import type { SentLink } from '@/services/sendQuoteService';
import { isEditable } from './documentState';
import { SentLinks } from './SentLinks';
import { toUserMessage } from '@/lib/userMessage';

interface Props {
  proposalId: string;
  status: string;
  /** It has been sent before, so coming off hold makes it Submitted again. */
  sent: boolean;
  versions: { id: string; number: number }[];
  currentVersionId: string | null;
  /** Archived ones too: a sent link keeps naming what it offered. */
  variations: { id: string; name: string }[];
  /** What can be won, as the dealer knows them: "1001.1 Kwik-Wall". */
  choices: { id: string; label: string }[];
  currentId?: string;
  onSendAgain: (link: SentLink) => void;
  /** The job it became. */
  projectId?: string | null;
  onChangeOrder?: () => void;
}

const ASK = {
  Won: { action: 'Mark as won', title: 'Mark This Proposal as Won?', text: 'This locks the proposal. Open links can no longer be signed.' },
  Rejected: { action: 'Mark as rejected', title: 'Mark This Proposal as Rejected?', text: 'This locks the proposal. Open links can no longer be signed.' },
} as const;

export function StatusMenu({ proposalId, status, sent, versions, currentVersionId, variations, choices, currentId, onSendAgain, projectId, onChangeOrder }: Props) {
  const [showLinks, setShowLinks] = useState(false);
  const { data: links, error: linksError } = useSentLinks(proposalId);
  const [asking, setAsking] = useState<keyof typeof ASK | null>(null);
  const [won, setWon] = useState<string>();
  const save = useSetBidStatus(proposalId);
  const ask = asking && ASK[asking];
  const pick = won ?? choices.find(c => c.id === currentId)?.id ?? choices[0]?.id;

  function start(next: keyof typeof ASK) {
    save.reset();
    setWon(undefined);
    setAsking(next);
  }

  // Nothing is locked by it, so it doesn't ask.
  const hold = (next: 'On-Hold' | 'Submitted' | 'Draft') => save.mutate({ status: next }, { onError: e => toast.error(e.message) });

  const chip = <StatusChip tone={PROPOSAL_STATUS_TONES[status] ?? 'neutral'}>{status}</StatusChip>;
  const editable = isEditable(status);
  // Opening them says what went wrong if they couldn't be loaded.
  const hasLinks = !!links?.length || !!linksError;
  const job = status === 'Won' && projectId;
  if (!editable && !hasLinks && !job && !onChangeOrder) return <span className="px-2">{chip}</span>;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-10 gap-2 px-2" aria-label={`Status: ${status}`} disabled={save.isPending}>
            {chip}
            <CaretDown className="h-4 w-4 text-[var(--content-muted-text)]" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48">
          {editable && (
            <>
              {status === 'On-Hold'
                ? <DropdownMenuItem className="gap-2" onSelect={() => hold(sent ? 'Submitted' : 'Draft')}>Take off hold</DropdownMenuItem>
                : <DropdownMenuItem className="gap-2" onSelect={() => hold('On-Hold')}><StatusOption status="On-Hold" /></DropdownMenuItem>}
              {(['Won', 'Rejected'] as const).map(s => <DropdownMenuItem key={s} className="gap-2" onSelect={() => start(s)}><StatusOption status={s} /></DropdownMenuItem>)}
            </>
          )}
          {job && <DropdownMenuItem asChild><Link to={`/project-board?project=${job}`}>Open project</Link></DropdownMenuItem>}
          {onChangeOrder && <DropdownMenuItem onSelect={onChangeOrder}>Start change order</DropdownMenuItem>}
          {editable && hasLinks && <DropdownMenuSeparator />}
          {hasLinks && <DropdownMenuItem onSelect={() => setShowLinks(true)}>Sent links</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={showLinks} onOpenChange={setShowLinks}>
        <DialogContent aria-describedby={undefined} className="flex max-h-[80dvh] max-w-lg flex-col gap-0 p-0">
          <DialogHeader className="px-4 pt-6 md:px-6"><DialogTitle>Sent Links</DialogTitle></DialogHeader>
          <div className="min-h-0 overflow-y-auto pb-2">
            <SentLinks proposalId={proposalId} status={status} versions={versions} currentVersionId={currentVersionId} variations={variations} onSendAgain={link => { setShowLinks(false); onSendAgain(link); }} />
          </div>
        </DialogContent>
      </Dialog>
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
            {save.error && <p role="alert" className="text-sm text-red-600">{toUserMessage(save.error.message)}</p>}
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
