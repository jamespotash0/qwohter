/** Every file on the proposal: what it was read as, whether it's fine, and which variation uses it. */

import { useState } from 'react';
import { CaretDown, FileText, WarningCircle } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { getDownloadUrl } from '@/services/attachmentsService';
import { checkOf, docName, type BidDocument } from '@/services/bidsService';

interface Props {
  documents: BidDocument[];
  fileNames: Record<string, string>;
  filePaths: Record<string, string>;
  quoteLabel: (variationId: string | null) => string | null;
  /** Open until the first price, then folded; the dealer's own click wins. */
  startOpen: boolean;
  /** Unset on a locked proposal. */
  onAdd?: () => void;
}

const KINDS: Record<string, string> = { drawing: 'Drawing', spec: 'Spec', photo: 'Photo', request: 'Customer request' };

function describe(d: BidDocument): { text: string; problem: boolean } {
  if (d.error) return { text: d.error, problem: true };
  if (d.status === 'pending') return { text: 'Reading…', problem: false };
  if (d.kind !== 'quote') return { text: `${KINDS[d.kind] ?? 'File'}, not used for pricing`, problem: false };
  const c = checkOf(d);
  if (!c) return { text: 'Quote, not checked', problem: false };
  if (c.ok) return { text: 'Quote, matches its total', problem: false };
  return c.accepted_by ? { text: 'Quote, difference accepted', problem: false } : { text: `Quote, ${c.flags.length} to resolve in the chat`, problem: true };
}

export function FilesPanel({ documents, fileNames, filePaths, quoteLabel, startOpen, onAdd }: Props) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const open = chosen ?? startOpen;
  const files = documents.map(d => ({ d, name: docName(d, fileNames), ...describe(d) }));
  const problems = files.filter(f => f.problem).length;

  async function show(d: BidDocument, name: string) {
    setFailed(null);
    const path = filePaths[d.attachment_id ?? ''];
    // Opened before the wait, or the browser blocks it as a pop-up.
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    const url = path ? await getDownloadUrl(path) : null;
    if (url) (tab ?? window).location.href = url;
    else { tab?.close(); setFailed(`${name} couldn't be opened. Try again.`); }
  }

  return (
    <div className="border-b border-[var(--line)] px-4 py-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" className="h-10 gap-2 px-2" aria-expanded={open} onClick={() => setChosen(!open)}>
          Files <span className="tabular-nums text-[var(--content-muted-text)]">{files.length}</span>
          <CaretDown className={`h-4 w-4 text-[var(--content-muted-text)] transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
        </Button>
        {!open && problems > 0 && (
          <span className="mr-auto flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300"><WarningCircle className="h-4 w-4" aria-hidden /><span>{problems} {problems === 1 ? 'needs' : 'need'} a look</span></span>
        )}
        {onAdd && <Button variant="ghost" size="sm" className="h-10 px-2 text-[var(--brand-coral-ink)]" onClick={onAdd}>Add files</Button>}
      </div>
      {open && files.length > 0 && (
        <ul className="max-h-48 overflow-y-auto pb-2">
          {files.map(({ d, name, text, problem }) => (
            <li key={d.id}>
              <button type="button" onClick={() => show(d, name)} className="flex w-full items-start gap-2 rounded-lg p-2 text-left hover:bg-[var(--accent-cream)]">
                {problem ? <WarningCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden /> : <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[var(--content-muted-text)]" aria-hidden />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-[var(--content-header-text)]" title={name}>{name}</span>
                  <span className={`block text-xs ${problem ? 'text-amber-700 dark:text-amber-300' : 'text-[var(--content-muted-text)]'}`}>{text}</span>
                </span>
                {d.kind === 'quote' && quoteLabel(d.variation_id) && <span className="shrink-0 text-xs leading-5 tabular-nums text-[var(--content-muted-text)]">{quoteLabel(d.variation_id)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {failed && <p role="alert" className="px-2 pb-2 text-red-600">{failed}</p>}
    </div>
  );
}
