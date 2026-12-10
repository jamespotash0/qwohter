/** About the whole proposal: what it is, where it stands, and getting it out. */

import { useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, DownloadSimple, GoogleDriveLogo, PaperPlaneTilt } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';

interface Props {
  title: string;
  /** Click the title to change it. Left out once the proposal can't be renamed. */
  rename?: (name: string) => Promise<unknown>;
  /** Number and customer. */
  detail: string;
  onBack: () => void;
  status?: ReactNode;
  download?: { busy: boolean; /** Why it's off. */ off: string | null; run: () => void };
  /** Left out when Google isn't connected. */
  googleDoc?: { busy: boolean; off: string | null; run: () => void };
  send?: { again: boolean; run: () => void };
}

const titleClass = 'text-base font-semibold leading-6 text-[var(--content-header-text)]';

function Title({ title, rename }: Pick<Props, 'title' | 'rename'>) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Enter saves, and then the field closing blurs it.
  const saving = useRef(false);
  if (!rename) return <h1 className={`truncate ${titleClass}`}>{title}</h1>;
  if (text === null) {
    return (
      <h1 className="flex min-w-0">
        <button type="button" aria-label={`Rename ${title}`} title="Rename" onClick={() => setText(title)} className={`-mx-1 truncate rounded px-1 hover:bg-[var(--accent-cream)] ${titleClass}`}>{title}</button>
      </h1>
    );
  }
  const close = () => { setText(null); setError(null); };
  async function save() {
    if (saving.current) return;
    const name = text!.trim();
    if (!name || name === title) return close();
    saving.current = true;
    try {
      await rename!(name);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The name wasn't saved. Try again.");
    } finally {
      saving.current = false;
    }
  }
  return (
    <>
      <input autoFocus aria-label="Proposal name" value={text} maxLength={120} onFocus={e => e.target.select()} onChange={e => setText(e.target.value)} onBlur={() => void save()}
        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void save(); if (e.key === 'Escape') close(); }}
        className={`-mx-1 block w-72 max-w-full rounded bg-transparent px-1 outline-none ring-1 ring-ring ${titleClass}`} />
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </>
  );
}

export function EditorHeader({ title, rename, detail, onBack, status, download, googleDoc, send }: Props) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--line)] px-4 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Button variant="ghost" size="icon" onClick={onBack} aria-label="Back" className="h-10 w-10 shrink-0">
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0">
          <Title title={title} {...(rename ? { rename } : {})} />
          <p className="truncate whitespace-nowrap text-xs tabular-nums text-[var(--content-muted-text)]">{detail}</p>
        </div>
        <div className="shrink-0">{status}</div>
      </div>
      {(download || googleDoc || send) && (
        <div className="flex w-full gap-2 sm:w-auto">
          {download && (
            <Button variant="outline" size="sm" className="h-10 flex-1 gap-2" onClick={download.run} disabled={download.busy || !!download.off} title={download.off ?? undefined}>
              <DownloadSimple className="h-4 w-4" aria-hidden /> {download.busy ? 'Making the PDF…' : 'Download PDF'}
            </Button>
          )}
          {googleDoc && (
            <Button variant="outline" size="sm" className="h-10 flex-1 gap-2" onClick={googleDoc.run} disabled={googleDoc.busy || !!googleDoc.off} title={googleDoc.off ?? 'An editable copy in your Google Drive. Changes there stay in Google.'}>
              <GoogleDriveLogo className="h-4 w-4" aria-hidden /> {googleDoc.busy ? 'Making the Doc…' : 'Google Docs'}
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
