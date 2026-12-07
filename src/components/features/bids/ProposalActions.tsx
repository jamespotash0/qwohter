/** The one next step a proposal's status allows (design §21). Sending checks first; the Send dialog is the confirm. */

import { PaperPlaneTilt } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';

export function ProposalActions({ status, onSend }: { status: string; onSend: () => void }) {
  if (status === 'Submitted') return <Button size="sm" variant="outline" className="h-10" onClick={onSend}>Send Again</Button>;
  if (status === 'Won') {
    // ponytail: change orders need the server side (design §20); enable when it lands.
    return <Button size="sm" variant="outline" className="h-10" disabled title="Arrives with change orders">Start a Change Order</Button>;
  }
  if (status !== 'Draft') return null;
  return (
    <Button size="sm" className="h-10 gap-2" onClick={onSend}>
      <PaperPlaneTilt className="h-4 w-4" /> Send for Submission
    </Button>
  );
}
