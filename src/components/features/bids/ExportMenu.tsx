/** Copies a proposal's document to a connected app (not the table's list export). Each app is one entry in useTargets; Dropbox would be next. */

import { useState, type ComponentType } from 'react';
import { useNavigate } from 'react-router-dom';
import { CaretDown, CloudArrowUp, GoogleDriveLogo } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/sonner';
import { useGoogleConnection } from '@/hooks/queries/useGoogleConnection';
import { exportGoogleDoc, type ExportDoc } from '@/services/downloadProposalService';

/** One document to export: a variation, or the proposal's newest document when left out. */
export interface ExportItem extends Omit<ExportDoc, 'proposalId'> { label?: string }

interface Target {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  connected: boolean;
  /** Makes the file and returns a link to open it. */
  run: (doc: ExportDoc) => Promise<string>;
}

function useTargets(orgId: string): Target[] {
  const { data: google } = useGoogleConnection(orgId || undefined);
  return [{ id: 'google-docs', label: 'Google Docs', icon: GoogleDriveLogo, connected: !!google?.isConnected, run: exportGoogleDoc }];
}

interface ItemsProps {
  proposalId: string;
  orgId: string;
  docs: ExportItem[];
  setBusy?: (busy: boolean) => void;
}

/** The apps as menu items, for any dropdown: the Copy to button's, or a table row's actions. */
export function ExportItems({ proposalId, orgId, docs, setBusy }: ItemsProps) {
  const navigate = useNavigate();
  const targets = useTargets(orgId);

  async function run(target: Target, doc: ExportItem) {
    // Opened before the wait, or the browser blocks it as a popup.
    const tab = window.open('', '_blank');
    setBusy?.(true);
    try {
      const url = await target.run({ proposalId, variationId: doc.variationId, renderId: doc.renderId });
      if (tab) tab.location.href = url;
      else window.open(url, '_blank');
    } catch (e) {
      tab?.close();
      toast.error(e instanceof Error ? e.message : `Couldn't copy it to ${target.label}. Try again.`);
    } finally {
      setBusy?.(false);
    }
  }

  return targets.map(t => {
    const Icon = t.icon;
    const name = <><Icon className="mr-2 h-4 w-4" aria-hidden />{t.label}</>;
    if (!t.connected) {
      return (
        <DropdownMenuItem key={t.id} onSelect={() => navigate('/settings?tab=integrations')}>
          {name}<span className="ml-auto pl-4 text-xs text-[var(--content-muted-text)]">Connect</span>
        </DropdownMenuItem>
      );
    }
    const [only] = docs;
    if (docs.length === 1 && only) return <DropdownMenuItem key={t.id} onSelect={() => void run(t, only)}>{name}</DropdownMenuItem>;
    return (
      <DropdownMenuSub key={t.id}>
        <DropdownMenuSubTrigger>{name}</DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          {docs.map(d => <DropdownMenuItem key={d.variationId} onSelect={() => void run(t, d)}>{d.label}</DropdownMenuItem>)}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    );
  });
}

/** Copies every document of many proposals to Google Docs, one after another; reports the count, not a tab each. */
export function useBulkCopy(orgId: string) {
  const navigate = useNavigate();
  const google = useTargets(orgId)[0]!;
  const [busy, setBusy] = useState(false);

  async function copy(proposals: { id: string; variations?: { id: string }[] | null }[]) {
    if (!google.connected) { navigate('/settings?tab=integrations'); return; }
    const docs = proposals.flatMap(p => p.variations?.length ? p.variations.map(v => ({ proposalId: p.id, variationId: v.id })) : [{ proposalId: p.id }]);
    setBusy(true);
    const id = toast.loading(`Copying ${docs.length} document${docs.length === 1 ? '' : 's'} to Google Docs…`);
    let failed = 0;
    // ponytail: one at a time to stay under Drive's rate limits; batch in the edge function if it gets slow.
    for (const doc of docs) await google.run(doc).catch(() => { failed++; });
    setBusy(false);
    const done = docs.length - failed;
    if (!failed) toast.success(`Copied ${done} document${done === 1 ? '' : 's'} to Google Drive`, { id });
    else toast.error(`Copied ${done} of ${docs.length}. ${failed} had no document yet or couldn't be copied.`, { id });
  }

  return { copy, busy, connected: google.connected };
}

interface Props {
  proposalId: string;
  orgId: string;
  docs: ExportItem[];
  /** Why there's nothing to export yet. */
  off?: string | null;
}

export function ExportMenu({ proposalId, orgId, docs, off }: Props) {
  const [busy, setBusy] = useState(false);
  const disabled = busy || !!off || !docs.length;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button variant="outline" size="sm" className="h-10 flex-1 gap-2" title={off ?? undefined}>
          <CloudArrowUp className="h-4 w-4" aria-hidden /> {busy ? 'Copying…' : 'Copy to…'} <CaretDown className="h-3 w-3" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuLabel className="text-xs font-normal text-[var(--content-muted-text)]">Copy the document to</DropdownMenuLabel>
        <ExportItems proposalId={proposalId} orgId={orgId} docs={docs} setBusy={setBusy} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
