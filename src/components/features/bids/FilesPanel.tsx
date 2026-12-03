/** Files on a bid: kind (correctable), check status, and the drop for more. */

import { CheckCircle, WarningCircle, Clock } from '@phosphor-icons/react';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { NewBidDropzone } from './NewBidDropzone';
import { useSetDocumentKind } from '@/hooks/queries/useBids';
import { checkOf, docName, type Bid, type BidDocument, type BidVariation } from '@/services/bidsService';

const KINDS: BidDocument['kind'][] = ['quote', 'drawing', 'spec', 'photo', 'request', 'other'];


function Status({ doc }: { doc: BidDocument }) {
  const c = checkOf(doc);
  if (doc.error) return <span className="flex items-center gap-1 text-red-600"><WarningCircle className="h-3.5 w-3.5" />{doc.error}</span>;
  if (!c) return <span className="flex items-center gap-1 text-gray-500"><Clock className="h-3.5 w-3.5" />Not checked</span>;
  if (c.ok) return <span className="flex items-center gap-1 text-green-600"><CheckCircle className="h-3.5 w-3.5" />Checked</span>;
  if (c.accepted_by) return <span className="flex items-center gap-1 text-green-600"><CheckCircle className="h-3.5 w-3.5" />Difference accepted</span>;
  return <span className="flex items-center gap-1 text-amber-600"><WarningCircle className="h-3.5 w-3.5" />{c.flags.length} to resolve</span>;
}

interface Props {
  bid: Bid;
  documents: BidDocument[];
  fileNames: Record<string, string>;
  variations: BidVariation[];
  current?: BidVariation;
  currentHasLines: boolean;
}

export function FilesPanel({ bid, documents, fileNames, variations, current, currentHasLines }: Props) {
  const setKind = useSetDocumentKind(bid.id);
  const varName = (id: string | null) => variations.find(v => v.id === id)?.name;
  return (
    <div className="space-y-3">
      <h2 className="text-sm font-semibold">Files</h2>
      <ul className="space-y-2">
        {documents.map(d => (
          <li key={d.id} className="space-y-1 rounded-lg border p-2 text-sm">
            <div className="truncate font-medium">{docName(d, fileNames)}</div>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={d.kind} onValueChange={kind => setKind.mutate({ id: d.id, kind })}>
                <SelectTrigger className="h-7 w-28 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{KINDS.map(k => <SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectContent>
              </Select>
              {varName(d.variation_id) && <Badge variant="secondary">{varName(d.variation_id)}</Badge>}
            </div>
            <div className="text-xs"><Status doc={d} /></div>
          </li>
        ))}
      </ul>
      {setKind.error && <p className="text-sm text-red-600">{setKind.error.message}</p>}
      <NewBidDropzone
        orgId={bid.organization_id}
        bid={bid}
        variationId={current?.id}
        variationName={currentHasLines ? current?.name : undefined}
      />
    </div>
  );
}
