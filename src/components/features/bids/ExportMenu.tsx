/** Copies one proposal's document to a connected app (not the table's list export). Each app is one entry in useTargets; Dropbox would be next. */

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

interface Props {
  proposalId: string;
  orgId: string;
  docs: ExportItem[];
  /** Why there's nothing to export yet. */
  off?: string | null;
  /** An icon button, for table rows. */
  compact?: boolean;
}

export function ExportMenu({ proposalId, orgId, docs, off, compact }: Props) {
  const navigate = useNavigate();
  const targets = useTargets(orgId);
  const [busy, setBusy] = useState(false);

  async function run(target: Target, doc: ExportItem) {
    // Opened before the wait, or the browser blocks it as a popup.
    const tab = window.open('', '_blank');
    setBusy(true);
    try {
      const url = await target.run({ proposalId, variationId: doc.variationId, renderId: doc.renderId });
      if (tab) tab.location.href = url;
      else window.open(url, '_blank');
    } catch (e) {
      tab?.close();
      toast.error(e instanceof Error ? e.message : `Couldn't copy it to ${target.label}. Try again.`);
    } finally {
      setBusy(false);
    }
  }

  const label = busy ? 'Copying…' : 'Copy to…';
  const disabled = busy || !!off || !docs.length;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        {compact ? (
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={busy ? label : 'Copy document to…'} title={off ?? 'Copy this proposal\'s document to Google Docs or another app'}>
            <CloudArrowUp className="h-4 w-4" aria-hidden />
          </Button>
        ) : (
          <Button variant="outline" size="sm" className="h-10 flex-1 gap-2" title={off ?? undefined}>
            <CloudArrowUp className="h-4 w-4" aria-hidden /> {label} <CaretDown className="h-3 w-3" aria-hidden />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuLabel className="text-xs font-normal text-[var(--content-muted-text)]">Copy the document to</DropdownMenuLabel>
        {targets.map(t => {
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
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
