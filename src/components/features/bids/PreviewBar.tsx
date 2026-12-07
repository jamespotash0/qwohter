/** About what's being shown: which variation, and which version. */

import { Plus } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import type { BidVariation, BidVersion } from '@/services/bidsService';
import { QuotePicker } from './QuotePicker';
import { VersionMenu } from './VersionMenu';

interface Props {
  bidId: string;
  number: string;
  variations: BidVariation[];
  /** Unset while a new variation waits for its quote. */
  current?: BidVariation;
  sellOf: (id: string) => number | undefined;
  onPick: (id: string) => void;
  /** Unset on a locked proposal. */
  onNew?: () => void;
  versions: BidVersion[];
  versionId: string | null;
}

export function PreviewBar({ bidId, number, variations, current, sellOf, onPick, onNew, versions, versionId }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] bg-[var(--content-bg)] px-4 py-2">
      {variations.length > 0 && <QuotePicker bidNumber={number} variations={variations} current={current} sellOf={sellOf} onPick={onPick} />}
      {onNew && (
        <Button variant="ghost" size="sm" className="h-10 gap-2 px-2 text-[var(--brand-coral-ink)]" onClick={onNew}>
          <Plus className="h-4 w-4" aria-hidden /> New variation
        </Button>
      )}
      <div className="ml-auto"><VersionMenu bidId={bidId} versions={versions} currentId={versionId} variationId={current?.id} /></div>
    </div>
  );
}
