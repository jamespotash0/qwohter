/** Proposal workspace, full screen: the chat on the left, the quote it's building on the right. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { bidKeys, useBid } from '@/hooks/queries/useBids';
import { useRealtimeSubscription } from '@/lib/realtimeSubscriptions';
import { ChatPanel } from '@/components/features/bids/ChatPanel';
import { QuotePanel } from '@/components/features/bids/QuotePanel';
import { HistoryPanel } from '@/components/features/bids/HistoryPanel';
import { DocumentPanel } from '@/components/features/bids/DocumentPanel';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { VersionMenu } from '@/components/features/bids/VersionMenu';
import { StatusBadge } from '@/components/features/bids/StatusBadge';
import { ProposalActions } from '@/components/features/bids/ProposalActions';
import { SendDialog, type SendOption, type SendTo } from '@/components/features/bids/SendDialog';
import { SentLinks } from '@/components/features/bids/SentLinks';
import { lockedDetail } from '@/components/features/bids/lockedDetail';
import { toast } from '@/components/ui/sonner';
import { checkOf, docName } from '@/services/bidsService';
import type { SentLink } from '@/services/sendQuoteService';
import { NEW_QUOTE as NEW, QuotePicker } from '@/components/features/bids/QuotePicker';
import { useTrackRecent } from '@/lib/recentItems';
import { price } from '@shared/bid/pricing.ts';
import { bidBlockers } from '@shared/bid/flags.ts';
import { diffVersions } from '@shared/bid/math.ts';
import { snapshotFrom } from '@shared/bid/snapshot.ts';
import type { LineStatus, Priced, PricingOp, Snapshot } from '@shared/bid/types.ts';

/** One workspace per proposal: going from one to another must not carry a typed customer, draft or issue along. */
export default function BidWorkspacePage() {
  const { bidId } = useParams();
  return <Workspace key={bidId} bidId={bidId} />;
}

function Workspace({ bidId }: { bidId: string | undefined }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: detail, error } = useBid(bidId);
  const data = useMemo(() => detail && lockedDetail(detail), [detail]);
  // A customer's signature turns the proposal Won while it's open here.
  useRealtimeSubscription('proposals', bidKeys.detail(bidId ?? ''), { filter: `id=eq.${bidId}`, events: ['UPDATE'] }, !!bidId);
  useTrackRecent(data ? { href: `/bids/${data.bid.id}`, title: `${data.bid.proposal_number} ${data.bid.project_name ?? ''}`, kind: 'Proposal' } : null);
  // The URL holds the picked variation for links; replace, so Back leaves the proposal instead of undoing a tab.
  const picked = searchParams.get('variation');
  // ?tab=document opens the Document tab, so the Send dialog can send people there.
  const tab = searchParams.get('tab') ?? 'quote';
  const setTab = (t: string) => setSearchParams(prev => { const n = new URLSearchParams(prev); n.set('tab', t); return n; }, { replace: true });
  const setPicked = (id: string) => setSearchParams(prev => { const n = new URLSearchParams(prev); n.set('variation', id); return n; }, { replace: true });
  // A direct link has no history to go back to.
  const back = () => (location.key === 'default' ? navigate('/proposals') : navigate(-1));

  const variations = (data?.variations ?? []).filter(v => v.status !== 'archived');
  // "new": no quote picked, so the next upload opens one; once it exists, switch to it.
  const known = useRef<Set<string>>(new Set());
  const startNew = () => { known.current = new Set(variations.map(v => v.id)); setPicked(NEW); };
  const fresh = picked === NEW ? variations.find(v => !known.current.has(v.id)) : undefined;
  useEffect(() => { if (fresh) setPicked(fresh.id); }, [fresh?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = picked === NEW ? undefined : variations.find(v => v.id === picked) ?? variations.find(v => v.id === data?.bid.won_variation_id) ?? variations[0];
  const currentDocs = (data?.documents ?? []).filter(d => d.variation_id === current?.id);
  const version = data?.versions.find(v => v.id === data.bid.current_version_id);
  const parent = data?.versions.find(v => v.id === version?.parent_id);
  const ops = (version?.ops ?? []) as PricingOp[];
  // Live lines with the current version's ops, so line edits show on their rows before the next Apply.
  const live = useMemo(() => snapshotFrom(data?.variations ?? [], data?.lines ?? []), [data?.variations, data?.lines]);
  const priced = useMemo(() => price(live, ops), [live, version?.ops]); // eslint-disable-line react-hooks/exhaustive-deps
  // The price is the applied version's stored totals, the same figure the list and dashboard show.
  const stored = Array.isArray((version?.totals as Priced | undefined)?.variations) ? (version!.totals as unknown as Priced) : undefined;
  const unapplied = useMemo(
    () => (version && stored ? diffVersions({ snapshot: version.snapshot as unknown as Snapshot, ops, priced: stored }, { snapshot: live, ops, priced }) : []),
    [version, stored, live, priced] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const locked = data?.bid.status === 'Won' ? 'won' : data?.bid.status === 'Rejected' ? 'lost' : null;
  const [sendIssues, setSendIssues] = useState<string[] | null>(null);
  const quoteSection = useRef<HTMLElement>(null);
  // `round` starts a blank form after each send; until then, what was typed survives a look at the document.
  const [send, setSend] = useState<{ opened: number | null; variationId: string; from: string; round: number; to?: SendTo; looking?: string }>({ opened: null, variationId: '', from: '', round: 0 });
  // Another price or variation is another offer, so Look It Over no longer carries its customer to the next send.
  const offer = (variationId?: string) => `${data?.bid.current_version_id}:${variationId}`;
  const shownOffer = offer(current?.id);
  useEffect(() => setSend(s => (s.looking && s.looking !== shownOffer ? { ...s, looking: undefined } : s)), [shownOffer]);
  function show(nextTab: string, variationId?: string) {
    setSend(s => ({ ...s, opened: null }));
    setSearchParams(prev => { const n = new URLSearchParams(prev); n.set('tab', nextTab); if (variationId) n.set('variation', variationId); return n; }, { replace: true });
    // On a phone the tabs sit below the chat.
    requestAnimationFrame(() => quoteSection.current?.scrollIntoView({ block: 'start' }));
  }

  const sells = new Map(priced.variations.flatMap(v => v.lines).filter(l => l.lineId).map(l => [l.lineId!, l.sellCents]));
  // A quote with no product lines has no real total yet, even if job-wide labor priced onto it.
  const sellOf = (id: string) =>
    data?.lines.some(l => l.variation_id === id && !l.removed_at) ? priced.variations.find(v => v.variationId === id)?.sellCents : undefined;
  const quoteLabel = (id: string | null) => {
    const i = variations.findIndex(v => v.id === id);
    return variations.length > 1 && i >= 0 ? `${data?.bid.proposal_number}.${i + 1}` : null;
  };

  // What can be sent: variations with lines, at the applied price (tax included).
  const options: SendOption[] = variations.flatMap(v => {
    const t = stored?.variations.find(x => x.variationId === v.id);
    return t && data && sellOf(v.id) !== undefined ? [{ id: v.id, number: quoteLabel(v.id) ?? data.bid.proposal_number, name: v.name, sellCents: t.sellCents }] : [];
  });

  // Send always re-checks everything; anything open goes to the chat instead of sending.
  function checkAndSend(again?: SentLink) {
    if (!data) return;
    const rows = data.lines.filter(l => !l.removed_at);
    const issues: string[] = [];
    if (!rows.length) issues.push('No lines yet. Drop the manufacturer quote in the chat.');
    else if (!version || !options.length) issues.push('Not priced yet. Apply a price in the chat.');
    if (unapplied.length) issues.push(`Changes since version ${version!.number} aren't applied yet. Apply a price in the chat to save them.`);
    const blockers = bidBlockers(
      data.documents.map(d => ({ ...d, name: docName(d, data.fileNames), check_result: checkOf(d) })),
      rows.map(l => ({ status: l.status as LineStatus, source_document_id: l.source_document_id }))
    );
    const wanted = variations.find(v => v.id === (again ? again.variation_id : current?.id));
    const option = options.find(o => o.id === wanted?.id);
    // Never another variation than the one asked for.
    if (!issues.length && !option) {
      issues.push(wanted ? `${[quoteLabel(wanted.id), wanted.name].filter(Boolean).join(' ')} has no price yet. Apply a price in the chat, or pick another quote to send.`
        : again ? 'The variation in that link is no longer on this proposal. Pick a quote at the top, then send it from there.' : 'This quote is still empty. Pick another quote at the top to send.');
    }
    if (issues.length || blockers.length || !option) {
      setSendIssues(issues);
      const [only, ...more] = [...issues, ...blockers];
      toast.error(more.length ? `Not sent: ${more.length + 1} to fix first. They're in the chat.` : `Not sent. ${only}`);
      return;
    }
    setSendIssues(null);
    setSend(s => ({
      ...s, opened: Date.now(), looking: undefined, variationId: option.id,
      // Back from Look It Over, the header's button carries on with the same customer and form.
      ...(s.looking && !again ? {} : { from: again?.id ?? '', to: again && { name: again.client_name, email: again.client_email, company: again.client_company } }),
    }));
  }

  return (
    // Covers the app shell: building a quote gets the whole screen, with Back to leave.
    <div className="fixed inset-0 z-40 flex flex-col bg-[var(--content-bg)]">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--line)] px-4 py-2 md:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button variant="ghost" size="icon" onClick={back} aria-label="Back" className="h-10 w-10 shrink-0">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold leading-6 text-[var(--content-header-text)]">{data?.bid.project_name || 'Proposal'}</h1>
            <p className="truncate whitespace-nowrap text-xs tabular-nums text-[var(--content-muted-text)]">{data?.bid.proposal_number ?? (error ? 'Could not load this proposal.' : '')}</p>
          </div>
        </div>
        {data && (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
            {variations.length > 0 && (
              <div className="col-span-2">
                <QuotePicker bidNumber={data.bid.proposal_number} variations={variations} current={current} sellOf={sellOf} onPick={setPicked} onNew={startNew} />
              </div>
            )}
            <StatusBadge status={data.bid.status ?? 'Draft'} />
            <VersionMenu versions={data.versions} currentId={data.bid.current_version_id} />
            <ProposalActions
              status={data.bid.status ?? 'Draft'}
              onSend={() => checkAndSend()}
            />
          </div>
        )}
      </header>

      {error && <p className="p-6 text-sm text-red-600">{error.message}</p>}
      {data && (
        <TooltipProvider>
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[75dvh_auto] overflow-y-auto overflow-x-hidden lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:grid-rows-1 lg:overflow-hidden">
            <section aria-label="Chat" className="min-h-0 border-[var(--line)] lg:border-r">
              <ChatPanel
                bid={data.bid}
                messages={data.messages}
                versions={data.versions}
                documents={data.documents}
                fileNames={data.fileNames}
                lines={data.lines}
                quoteLabel={quoteLabel}
                hasFiles={currentDocs.length > 0}
                variationId={current?.id}
                initialText={searchParams.get('ask') ?? undefined}
                sendIssues={sendIssues}
                locked={locked}
              />
            </section>
            <section ref={quoteSection} aria-label="Quote" className="border-t border-[var(--line)] lg:min-h-0 lg:border-t-0">
              <Tabs value={tab} onValueChange={setTab} className="flex flex-col lg:h-full lg:min-h-0">
                <TabsList className="shrink-0 px-6">
                  <TabsTrigger value="quote">Quote</TabsTrigger>
                  <TabsTrigger value="document">Document</TabsTrigger>
                  <TabsTrigger value="sent">Sent</TabsTrigger>
                  <TabsTrigger value="history">History</TabsTrigger>
                </TabsList>
                <TabsContent value="quote" className="mt-0 lg:min-h-0 lg:flex-1">
              <QuotePanel
                data={data}
                variations={variations}
                current={current}
                priced={priced}
                sells={sells}
                stored={stored}
                versionNumber={version?.number}
                unapplied={unapplied}
                locked={!!locked}
                previous={parent && { number: parent.number, totals: parent.totals as unknown as Priced }}
              />
                </TabsContent>
                {/* Stays mounted so a document being written keeps going while someone looks at the Quote. */}
                <TabsContent value="document" forceMount className="mt-0 data-[state=inactive]:hidden lg:min-h-0 lg:flex-1">
                  <DocumentPanel
                    bid={data.bid}
                    variationId={current?.id}
                    versionId={data.bid.current_version_id}
                    versions={data.versions}
                    priced={!!version && current !== undefined && sellOf(current.id) !== undefined}
                    unapplied={unapplied.length > 0}
                    active={tab === 'document' && send.opened === null}
                  />
                </TabsContent>
                <TabsContent value="sent" className="mt-0 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
                  <SentLinks proposalId={data.bid.id} status={data.bid.status ?? 'Draft'} versions={data.versions} currentVersionId={data.bid.current_version_id} variations={detail?.variations ?? []} onSendAgain={checkAndSend} />
                </TabsContent>
                <TabsContent value="history" className="mt-0 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
                  <HistoryPanel bidId={data.bid.id} variations={detail?.variations ?? []} />
                </TabsContent>
              </Tabs>
            </section>
          </div>
        </TooltipProvider>
      )}
      {data && (
        <SendDialog
          key={`${send.from}:${send.round}`}
          bid={data.bid}
          versions={data.versions}
          options={options}
          variationId={send.variationId}
          onPick={variationId => setSend(s => ({ ...s, variationId }))}
          to={send.to}
          opened={send.opened}
          onClose={sent => { setSend(s => ({ ...s, opened: null, looking: undefined, round: s.round + (sent ? 1 : 0) })); if (sent) show('sent'); }}
          onLook={id => { show('document', id); setSend(s => ({ ...s, looking: offer(id) })); }}
        />
      )}
    </div>
  );
}
