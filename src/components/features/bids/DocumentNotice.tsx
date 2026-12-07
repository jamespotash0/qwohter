/** What the engine said about the last request: its note or error, and any closing-text change, before and after. */

import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { STYLE_LEAD, type Explained } from './documentState';
import type { LockedChange } from '@/services/proposalDocumentService';

export interface Outcome {
  note?: string;
  /** The engine left the document as it was and said why. */
  declined?: boolean;
  error?: Explained;
  changes?: LockedChange[];
}

export function DocumentNotice({ outcome, onDismiss, onFresh, busy }: { outcome: Outcome; onDismiss: () => void; onFresh: () => void; busy: boolean }) {
  const { note, error, changes, declined } = outcome;
  return (
    <div className="space-y-3 border-b border-[var(--line)] px-4 py-3 text-sm md:px-6" role="status">
      {changes?.map(c => (
        <div key={c.name} className="space-y-2">
          <p className="font-medium text-[var(--content-header-text)]">Your closing text changed ({c.name}). Your customer will read the After.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {([['Before', c.before], ['After', c.after]] as const).map(([label, text]) => (
              <div key={label} className="border border-[var(--line)] p-2">
                <p className="text-xs font-medium text-[var(--content-muted-text)]">{label}</p>
                <p className="whitespace-pre-wrap break-words text-[var(--content-header-text)]">{text || 'Nothing'}</p>
              </div>
            ))}
          </div>
        </div>
      ))}
      {note && <p className="whitespace-pre-wrap text-[var(--content-header-text)]">{note}</p>}
      {declined && <p className="text-[var(--content-muted-text)]">{STYLE_LEAD}<Link to="/knowledge" className="underline">Knowledge → Proposal Style</Link>.</p>}
      {error && (
        <div className="space-y-1">
          <p className="text-red-600" role="alert">{error.text}</p>
          {error.style && <p className="text-[var(--content-muted-text)]">{STYLE_LEAD}<Link to="/knowledge" className="underline">Knowledge → Proposal Style</Link>.</p>}
          {error.fresh && <Button size="sm" variant="outline" onClick={onFresh} disabled={busy}>Write it fresh</Button>}
        </div>
      )}
      <Button size="sm" variant="ghost" onClick={onDismiss} className="-ml-3">{changes?.length ? 'Got it' : 'Dismiss'}</Button>
    </div>
  );
}
