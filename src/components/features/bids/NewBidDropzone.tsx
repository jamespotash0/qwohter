/** Drop quote files to start a bid, or to add files to an existing one. */

import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { UploadSimple, WarningCircle, CheckCircle } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { createBid, uploadBidFiles, type Bid, type UploadResult } from '@/services/bidsService';
import { bidKeys } from '@/hooks/queries/useBids';

interface Props {
  orgId: string;
  /** Add to this bid instead of creating one. */
  bid?: Pick<Bid, 'id' | 'organization_id'>;
  variationId?: string;
}

export function NewBidDropzone({ orgId, bid, variationId }: Props) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<UploadResult[]>([]);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handle(list: FileList | File[]) {
    const files = Array.from(list);
    if (!files.length || busy) return;
    setBusy(true);
    setError(null);
    setResults([]);
    try {
      const target = bid ?? (await createBid(orgId, (files[0]?.name ?? 'New bid').replace(/\.[^.]+$/, '')));
      const res = await uploadBidFiles(target, files, variationId);
      setResults(res);
      qc.invalidateQueries({ queryKey: bidKeys.all });
      if (!bid) {
        // Stay put when a file failed so its message can be read.
        if (res.every(r => r.ok)) navigate(`/bids/${target.id}`);
        else setCreatedId(target.id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the bid.');
    } finally {
      setBusy(false);
    }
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

      {error && <p className="text-sm text-red-600">{error}</p>}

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
                    {d}: already on this bid.
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}

      {createdId && (
        <Button variant="outline" onClick={() => navigate(`/bids/${createdId}`)}>
          Open the bid
        </Button>
      )}
    </div>
  );
}
