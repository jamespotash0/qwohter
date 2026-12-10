/** Every signing link sent for this proposal: who has it, what it offers and where it stands. */

import { useState } from 'react';
import { format } from 'date-fns';
import { StatusChip, type Tone } from '@/components/common/backoffice';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useCancelLink, useSentLinks } from '@/hooks/queries/useSentLinks';
import { getSigningUrl } from '@/services/proposalSigningService';
import { customerOf, linkStatus, olderOffers, signedPdfUrl, stillSigns, type LinkStatus, type SentLink } from '@/services/sendQuoteService';
import { fmtCents } from '@shared/bid/money.ts';
import { CopyLink } from './CopyLink';
import { isEditable } from './documentState';
import { toUserMessage } from '@/lib/userMessage';

interface Props {
  proposalId: string;
  status: string;
  versions: { id: string; number: number }[];
  currentVersionId: string | null;
  /** Archived ones too: a link keeps naming what it offered. */
  variations: { id: string; name: string }[];
  onSendAgain: (link: SentLink) => void;
}

const TONE: Partial<Record<LinkStatus, Tone>> = { Viewed: 'info', Signed: 'success' };
const day = (d: string) => format(new Date(d), 'MMM d, yyyy');

export function SentLinks({ proposalId, status, versions, currentVersionId, variations, onSendAgain }: Props) {
  const { data: links, error } = useSentLinks(proposalId);
  const cancel = useCancelLink(proposalId);
  const [asking, setAsking] = useState<SentLink | null>(null);
  const [failed, setFailed] = useState<{ id: string; text: string } | null>(null);

  async function attempt(id: string, what: () => Promise<unknown>) {
    setFailed(null);
    try {
      await what();
    } catch (e) {
      setFailed({ id, text: e instanceof Error ? toUserMessage(e.message) : 'Something went wrong. Try again.' });
    }
  }

  async function openPdf(path: string) {
    // Opened before the wait, or the browser blocks it as a pop-up.
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    try {
      const url = await signedPdfUrl(path);
      (tab ?? window).location.href = url;
    } catch (e) {
      tab?.close();
      throw e;
    }
  }

  if (error && !links) return <p className="px-4 py-4 text-sm text-red-600 md:px-6">{toUserMessage(error.message)}</p>;
  if (!links) return <p className="px-4 py-4 text-sm text-[var(--content-muted-text)] md:px-6">Loading…</p>;
  const older = olderOffers(links, status, currentVersionId);
  return (
    <div className="px-4 md:px-6">
      {status === 'Submitted' && (
        <p className="pt-4 text-sm text-[var(--content-muted-text)]">A signature marks this proposal Won.</p>
      )}
      {status === 'On-Hold' && !!links.length && <p className="pt-4 text-sm text-[var(--content-muted-text)]">Nobody can sign while this is on hold.</p>}
      {!links.length && <p className="py-4 text-sm text-[var(--content-muted-text)]">No links have been sent from here.</p>}
      <ul className="divide-y divide-[var(--line)]">
        {links.map(l => {
          const state = linkStatus(l, links, status);
          const open = state === 'Sent' || state === 'Viewed';
          const variation = variations.length > 1 ? variations.find(v => v.id === l.variation_id)?.name : undefined;
          const version = versions.find(v => v.id === l.proposal_version_id)?.number;
          const dates = [
            l.created_at && `Sent ${day(l.created_at)}`, l.first_viewed_at && `Viewed ${day(l.first_viewed_at)}`, l.signed_at && `Signed ${day(l.signed_at)}`,
            l.expires_at && (open || state === 'Expired') && `${open ? 'Expires' : 'Expired'} ${day(l.expires_at)}`,
          ].filter(Boolean);
          return (
            <li key={l.id} className="space-y-2 py-4 text-sm">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="break-words font-medium text-[var(--content-header-text)]">{customerOf(l)}</p>
                  <p className="break-words text-[var(--content-muted-text)]">{[l.client_company, l.client_name && l.client_email].filter(Boolean).join(', ')}</p>
                </div>
                <StatusChip tone={TONE[state] ?? 'neutral'}>{state}</StatusChip>
              </div>
              <div className="flex flex-wrap justify-between gap-x-4 tabular-nums text-[var(--content-header-text)]">
                <span>{[l.documentNumber, variation].filter(Boolean).join(' ')}</span>
                <span>{version && `Version ${version}, `}{l.total_cents !== null && fmtCents(l.total_cents)}</span>
              </div>
              <p className="text-xs tabular-nums text-[var(--content-muted-text)]">{dates.join(' · ')}</p>
              {older.includes(l) && (
                <p className="break-words rounded-md bg-amber-50 px-4 py-2 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">{stillSigns(l, versions)}. Send again or cancel the link.</p>
              )}
              {open && l.emailed === false && <p className="text-[var(--content-header-text)]">The email didn't go out. Copy the link and send it yourself, or send it again.</p>}
              <div className="flex flex-wrap gap-2">
                {l.signedPdfPath && state === 'Signed' && (
                  <Button size="sm" variant="outline" className="h-10" onClick={() => attempt(l.id, () => openPdf(l.signedPdfPath!))}>Open Signed PDF</Button>
                )}
                {open && <CopyLink url={getSigningUrl(l.access_token)} />}
                {isEditable(status) && <Button size="sm" variant="outline" className="h-10" onClick={() => onSendAgain(l)}>Send Again</Button>}
                {open && <Button size="sm" variant="ghost" className="h-10" disabled={cancel.isPending} onClick={() => setAsking(l)}>Cancel Link</Button>}
              </div>
              {failed?.id === l.id && <p role="alert" className="text-red-600">{failed.text}</p>}
            </li>
          );
        })}
      </ul>
      <AlertDialog open={!!asking} onOpenChange={o => { if (!o) setAsking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel This Link?</AlertDialogTitle>
            <AlertDialogDescription>{asking && customerOf(asking)} can no longer open or sign it. You can send a new one.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep Link</AlertDialogCancel>
            <AlertDialogAction onClick={() => asking && attempt(asking.id, () => cancel.mutateAsync(asking.id))}>Cancel Link</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
