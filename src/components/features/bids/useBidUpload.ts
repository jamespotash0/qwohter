/** Upload files to a proposal, creating one first when none is given; opens a new bid once every file is read. */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { createBid, uploadBidFiles, type Bid, type UploadResult } from '@/services/bidsService';
import { bidKeys } from '@/hooks/queries/useBids';

export function useBidUpload(orgId: string | undefined, bid?: Pick<Bid, 'id' | 'organization_id'>) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<UploadResult[]>([]);
  const [created, setCreated] = useState<Bid | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Omitting variationId makes bid-ingest open a new variation.
  async function upload(files: File[], variationId?: string) {
    if (!files.length || busy) return;
    if (!orgId && !bid) return setError('Your organization is still loading. Try again in a moment.');
    setBusy(true);
    setError(null);
    setResults([]);
    setCreated(null);
    let newBid: Bid | undefined;
    try {
      if (!bid) newBid = await createBid(orgId!, (files[0]?.name ?? 'New bid').replace(/\.[^.]+$/, ''));
      const res = await uploadBidFiles(bid ?? newBid!, files, variationId);
      setResults(res);
      qc.invalidateQueries({ queryKey: bidKeys.all });
      // Stay put when a file failed so its message can be read.
      if (newBid) {
        if (res.every(r => r.ok)) navigate(`/bids/${newBid.id}`);
        else setCreated(newBid);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the proposal.');
      // The proposal exists even though the upload threw; say so rather than leave it unseen.
      if (newBid) setCreated(newBid);
    } finally {
      setBusy(false);
    }
  }

  return { busy, results, created, error, upload };
}
