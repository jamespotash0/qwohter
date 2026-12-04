/** The one next step a proposal's status allows (design §21). Sending always asks first, then checks. */

import { useState } from 'react';
import { PaperPlaneTilt } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface Props {
  status: string;
  /** What's being sent, e.g. "Version 2: 1003.1 $28,992.60, 1003.2 $26,730.00". */
  sending: string;
  onSend: () => void;
}

export function ProposalActions({ status, sending, onSend }: Props) {
  const [asking, setAsking] = useState(false);

  if (status === 'Submitted') {
    return <p className="text-xs text-[var(--content-muted-text)]">Waiting on the customer. Set Won or Rejected from the Proposals list.</p>;
  }
  if (status === 'Won') {
    // ponytail: change orders need the server side (design §20); enable when it lands.
    return <Button size="sm" variant="outline" className="h-10" disabled title="Arrives with change orders">Start a Change Order</Button>;
  }
  if (status !== 'Draft') return null;

  return (
    <>
      <Button size="sm" className="h-10 gap-2" onClick={() => setAsking(true)}>
        <PaperPlaneTilt className="h-4 w-4" /> Send for Submission
      </Button>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Send This Proposal?</AlertDialogTitle>
            <AlertDialogDescription>
              {sending}. I'll check everything first; anything still open shows up in the chat instead of sending.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not Yet</AlertDialogCancel>
            <AlertDialogAction onClick={onSend}>Check and Send</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
