/** Upload files to a proposal, creating one first when none is given; opens a new bid once every file is read. */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { createBid, uploadBidFiles, type Bid, type UploadResult } from '@/services/bidsService';
import { fileTitle, NEW_PROPOSAL } from '@shared/bid/jobName.ts';
import { bidKeys } from '@/hooks/queries/useBids';
import { toUserMessage } from '@/lib/userMessage';

// bid_number mirrors proposal_number for the dashboard thread, which still reads it.
type Created = Bid & { bid_number: string };

export function useBidUpload(orgId: string | null | undefined, bid?: Pick<Bid, 'id' | 'organization_id'>) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<UploadResult[]>([]);
  const [created, setCreated] = useState<Created | null>(null);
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
      if (!bid) newBid = await createBid(orgId!, files[0] ? fileTitle(files[0].name) : NEW_PROPOSAL);
      const res = (await uploadBidFiles(bid ?? newBid!, files, variationId))
        .map(r => (r.error ? { ...r, error: toUserMessage(r.error) } : r));
      setResults(res);
      qc.invalidateQueries({ queryKey: bidKeys.all });
      qc.invalidateQueries({ queryKey: ['proposals'] });
      // Stay put when a file failed so its message can be read.
      if (newBid) {
        if (res.every(r => r.ok)) navigate(`/bids/${newBid.id}`);
        else setCreated({ ...newBid, bid_number: newBid.proposal_number });
      }
    } catch (e) {
      setError(toUserMessage(e instanceof Error ? e.message : 'Could not start the proposal.'));
      // The proposal exists even though the upload threw; say so rather than leave it unseen.
      if (newBid) setCreated({ ...newBid, bid_number: newBid.proposal_number });
    } finally {
      setBusy(false);
    }
  }

  function clear() {
    setResults([]);
    setCreated(null);
    setError(null);
  }

  return { busy, results, created, error, upload, clear };
}
