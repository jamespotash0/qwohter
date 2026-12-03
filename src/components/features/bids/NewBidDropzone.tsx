/** Drop quote files to start a proposal, or to add files to an existing one. */

import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UploadSimple, WarningCircle, CheckCircle } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Bid } from '@/services/bidsService';
import { useBidUpload } from './useBidUpload';

interface Props {
  orgId: string;
  /** Add to this bid instead of creating one. */
  bid?: Pick<Bid, 'id' | 'organization_id'>;
  variationId?: string;
  /** Set when the current variation already has lines: asks where dropped files go. */
  variationName?: string;
}

export function NewBidDropzone({ orgId, bid, variationId, variationName }: Props) {
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [pending, setPending] = useState<File[]>([]);
  const { busy, results, created, error, upload } = useBidUpload(orgId, bid);

  function handle(list: FileList | File[], choice?: 'current' | 'new') {
    const files = Array.from(list);
    if (!files.length || busy) return;
    if (bid && variationName && !choice) return setPending(files);
    setPending([]);
    upload(files, choice === 'new' ? undefined : variationId);
  }

  return (
    <div className="space-y-3">
      <div
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
        onDragOver={e => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={e => {
          e.preventDefault();
          setOver(false);
          handle(e.dataTransfer.files);
        }}
        className={cn(
          'flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed py-10 text-center text-sm text-gray-500 transition-colors',
          over ? 'border-primary bg-primary/5' : 'border-gray-300 dark:border-gray-700'
        )}
      >
        <UploadSimple className="h-6 w-6" />
        <p>{busy ? 'Reading files...' : 'Drop manufacturer quotes, plans or request emails here, or click to choose'}</p>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={e => {
            if (e.target.files) handle(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {pending.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>New variation or add to {variationName}?</span>
          <Button size="sm" onClick={() => handle(pending, 'new')}>New variation</Button>
          <Button size="sm" variant="outline" onClick={() => handle(pending, 'current')}>Add to {variationName}</Button>
          <Button size="sm" variant="ghost" onClick={() => setPending([])}>Cancel</Button>
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {created && !bid && !results.some(r => r.ok) && (
        <p className="text-sm text-red-600">
          Proposal {created.bid_number} was created, but none of the files could be read.
        </p>
      )}

      {results.length > 0 && (
        <ul className="space-y-1 text-sm">
          {results.map((r, i) => (
            <li key={i} className="flex items-start gap-2">
              {r.ok ? (
                <CheckCircle className="mt-0.5 h-4 w-4 text-green-600" />
              ) : (
                <WarningCircle className="mt-0.5 h-4 w-4 text-red-600" />
              )}
              <span>
                {r.name}
                {r.error && <span className="ml-2 text-red-600">{r.error}</span>}
                {r.duplicates?.map(d => (
                  <span key={d} className="ml-2 text-amber-600">
                    {d}: already on this proposal.
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}

      {created && (
        <Button variant="outline" onClick={() => navigate(`/bids/${created.id}`)}>
          Open the proposal
        </Button>
      )}
    </div>
  );
}
