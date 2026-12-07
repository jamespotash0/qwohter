/** About the whole proposal: what it is, where it stands, and getting it out. */

import type { ReactNode } from 'react';
import { ArrowLeft, DownloadSimple, PaperPlaneTilt } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';

interface Props {
  title: string;
  /** Number and customer. */
  detail: string;
  onBack: () => void;
  status?: ReactNode;
  download?: { busy: boolean; /** Why it's off. */ off: string | null; run: () => void };
  send?: { again: boolean; run: () => void };
}

export function EditorHeader({ title, detail, onBack, status, download, send }: Props) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--line)] px-4 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Button variant="ghost" size="icon" onClick={onBack} aria-label="Back" className="h-10 w-10 shrink-0">
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold leading-6 text-[var(--content-header-text)]">{title}</h1>
          <p className="truncate whitespace-nowrap text-xs tabular-nums text-[var(--content-muted-text)]">{detail}</p>
        </div>
        <div className="shrink-0">{status}</div>
      </div>
      {(download || send) && (
        <div className="flex w-full gap-2 sm:w-auto">
          {download && (
            <Button variant="outline" size="sm" className="h-10 flex-1 gap-2" onClick={download.run} disabled={download.busy || !!download.off} title={download.off ?? undefined}>
              <DownloadSimple className="h-4 w-4" aria-hidden /> {download.busy ? 'Making the PDF…' : 'Download PDF'}
            </Button>
          )}
          {send && (
            <Button size="sm" className="h-10 flex-1 gap-2" onClick={send.run} aria-label={send.again ? 'Send proposal again' : 'Send proposal'}>
              <PaperPlaneTilt className="h-4 w-4" aria-hidden /> {send.again ? 'Send again' : 'Send'}
            </Button>
          )}
        </div>
      )}
    </header>
  );
}
