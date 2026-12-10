/** The proposal editor: the chat on the left, the proposal it's making on the right. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { WarningCircle } from '@phosphor-icons/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/sonner';
import { useRenameBid } from '@/hooks/queries/useBids';
import { useProposalDocument } from '@/hooks/queries/useProposalDocument';
import { useSentLinks } from '@/hooks/queries/useSentLinks';
import { checkOf, docName, type BidDetail } from '@/services/bidsService';
import { useGoogleConnection } from '@/hooks/queries/useGoogleConnection';
import { downloadQuote, exportGoogleDoc, pdfName, saveFrom } from '@/services/downloadProposalService';
import { olderOffers, signedPdfUrl, stillSigns, type SentLink } from '@/services/sendQuoteService';
import { bidBlockers } from '@shared/bid/flags.ts';
import { diffVersions } from '@shared/bid/math.ts';
import { price } from '@shared/bid/pricing.ts';
import { snapshotFrom } from '@shared/bid/snapshot.ts';
import type { LineStatus, Priced, PricingOp, Snapshot } from '@shared/bid/types.ts';
import { ChatPanel } from './ChatPanel';
import { downloadBlock, isEditable, type Block } from './documentState';
import { ChangeOrderBar, StartChangeOrder } from './ChangeOrder';
import { EditorHeader } from './EditorHeader';
import { PreviewBar } from './PreviewBar';
import { PreviewPanel } from './PreviewPanel';
import { NEW_QUOTE as NEW } from './QuotePicker';
import { SendDialog, type SendOption, type SendTo } from './SendDialog';
import { StatusMenu } from './StatusMenu';

interface Props {
  /** A locked proposal as it was signed or last priced. */
  data: BidDetail;
  /** Every variation, archived ones too: sent links keep naming what they offered. */
  allVariations: BidDetail['variations'];
  onBack: () => void;
}

export function ProposalEditor({ data, allVariations, onBack }: Props) {
  const [searchParams, setSearchParams] = useSearchParams();
  const status = data.bid.status ?? 'Draft';
  // An open change order makes a won proposal work like a draft. Its status stays Won.
  const co = data.changeOrder;
  const mode = co ? 'Draft' : status;
  const [startingCo, setStartingCo] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  // The URL holds the picked variation for links; replace, so Back leaves the proposal instead of undoing a tab.
  const picked = searchParams.get('variation');
  const setPicked = (id: string) => setSearchParams(prev => { const n = new URLSearchParams(prev); n.set('variation', id); return n; }, { replace: true });
  const variations = data.variations.filter(v => v.status !== 'archived');
  // "new": no quote picked, so the next upload opens one; once it exists, switch to it.
  const known = useRef<Set<string>>(new Set());
  const startNew = () => {
    known.current = new Set(variations.map(v => v.id));
    if (variations.length) setPicked(NEW);
    picker.current?.click();
  };
  const fresh = picked === NEW ? variations.find(v => !known.current.has(v.id)) : undefined;
  useEffect(() => { if (fresh) setPicked(fresh.id); }, [fresh?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = picked === NEW ? undefined : variations.find(v => v.id === picked) ?? variations.find(v => v.id === data.bid.won_variation_id) ?? variations[0];
  const version = data.versions.find(v => v.id === data.bid.current_version_id);
  const ops = (version?.ops ?? []) as PricingOp[];
  // Live lines with the current version's ops, so line edits show on their rows before the next Apply.
  const live = useMemo(() => snapshotFrom(data.variations, data.lines), [data.variations, data.lines]);
  const priced = useMemo(() => price(live, ops), [live, version?.ops]); // eslint-disable-line react-hooks/exhaustive-deps
  // The price is the applied version's stored totals, the same figure the list and dashboard show.
  const stored = Array.isArray((version?.totals as Priced | undefined)?.variations) ? (version!.totals as unknown as Priced) : undefined;
  const unapplied = useMemo(
    () => (version && stored ? diffVersions({ snapshot: version.snapshot as unknown as Snapshot, ops, priced: stored }, { snapshot: live, ops, priced }) : []),
    [version, stored, live, priced] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const locked = co ? null : data.bid.status === 'Won' ? 'won' : data.bid.status === 'Rejected' ? 'lost' : null;
  const [sendIssues, setSendIssues] = useState<string[] | null>(null);
  const preview = useRef<HTMLElement>(null);
  // `round` starts a blank form after each send; until then, what was typed survives a look at the document.
  const [send, setSend] = useState<{ opened: number | null; variationId: string; from: string; round: number; to?: SendTo; looking?: string }>({ opened: null, variationId: '', from: '', round: 0 });
  // Another price or variation is another offer, so Look It Over no longer carries its customer to the next send.
  const offer = (variationId?: string) => `${data.bid.current_version_id}:${variationId}`;
  const shownOffer = offer(current?.id);
  useEffect(() => setSend(s => (s.looking && s.looking !== shownOffer ? { ...s, looking: undefined } : s)), [shownOffer]);
  function look(variationId: string) {
    setPicked(variationId);
    setSend(s => ({ ...s, opened: null, looking: offer(variationId) }));
    // On a phone the preview sits below the chat.
    requestAnimationFrame(() => preview.current?.scrollIntoView({ block: 'start' }));
  }

  // A quote with no product lines has no real total yet, even if job-wide labor priced onto it.
  const sellOf = (id: string) =>
    data.lines.some(l => l.variation_id === id && !l.removed_at) ? priced.variations.find(v => v.variationId === id)?.sellCents : undefined;
  const quoteLabel = (id: string | null) => {
    const i = variations.findIndex(v => v.id === id);
    return variations.length > 1 && i >= 0 ? `${data.bid.proposal_number}.${i + 1}` : null;
  };

  const nameOf = (id: string | null) => {
    const v = variations.find(x => x.id === id);
    return v ? [quoteLabel(v.id), v.name].filter(Boolean).join(' ') : null;
  };

  // What can be sent: variations with lines, at the applied price (tax included).
  const options: SendOption[] = variations.flatMap(v => {
    const t = stored?.variations.find(x => x.variationId === v.id);
    return t && sellOf(v.id) !== undefined ? [{ id: v.id, number: quoteLabel(v.id) ?? data.bid.proposal_number, name: v.name, sellCents: t.sellCents }] : [];
  });

  // Send always re-checks everything; anything open goes to the chat instead of sending.
  function checkAndSend(again?: SentLink) {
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
      issues.push(wanted ? `${nameOf(wanted.id)} has no price yet. Apply a price in the chat, or pick another variation to send.`
        : again ? 'The variation in that link is no longer on this proposal. Pick a variation above the preview, then send it from there.' : 'This variation is still empty. Pick another one to send.');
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

  const number = data.bid.proposal_number;
  // As the database prices the contract: the variation that won, or the dearest when that wasn't recorded.
  const wonSell = (versionId: string | null) => {
    const all = (data.versions.find(v => v.id === versionId)?.totals as unknown as Priced | undefined)?.variations ?? [];
    const won = data.bid.won_variation_id;
    return won ? all.find(v => v.variationId === won)?.sellCents : all.length ? Math.max(...all.map(v => v.sellCents)) : undefined;
  };
  const priceable = options.some(o => o.id === current?.id);
  const doc = useProposalDocument({
    proposalId: data.bid.id, variationId: current?.id, orgId: data.bid.organization_id ?? '', status: mode, priced: priceable, versionId: data.bid.current_version_id, active: send.opened === null,
  });
  const rename = useRenameBid(data.bid);
  // A saved document prints the name it was written with. Refreshing it is free; once per name, in case it can't be.
  const refreshed = useRef('');
  const printed = doc.saved?.proposalVersionId === data.bid.current_version_id ? doc.saved?.projectName : undefined;
  const runDoc = doc.run;
  useEffect(() => {
    const name = data.bid.project_name ?? '';
    const key = `${current?.id}:${name}`;
    if (printed === undefined || printed === name || doc.slot || status !== 'Draft' || refreshed.current === key) return;
    refreshed.current = key;
    void runDoc({});
  }, [printed, data.bid.project_name, current?.id, doc.slot, status, runDoc]);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [part, setPart] = useState<Block | null>(null);
  // Another variation's parts aren't this one's, even while its document is still loading.
  useEffect(() => { setPart(null); setBlocks([]); }, [current?.id]);

  const { data: links } = useSentLinks(data.bid.id);
  const [older, ...others] = olderOffers(links, status, data.bid.current_version_id);
  // Once a change order is approved, the signed file no longer shows the contract.
  const signedPdf = isEditable(mode) ? undefined : links?.find(l => l.signedPdfPath && l.variation_id === current?.id && l.proposal_version_id === data.bid.current_version_id)?.signedPdfPath;
  const [download, setDownload] = useState<{ busy: boolean; error?: string }>({ busy: false });
  async function runDownload() {
    if (!current) return;
    const fileName = pdfName(quoteLabel(current.id) ?? number, data.bid.project_name);
    setDownload({ busy: true });
    try {
      // What the customer signed is its own file.
      if (signedPdf) saveFrom(await signedPdfUrl(signedPdf, fileName), fileName);
      else await downloadQuote({ proposalId: data.bid.id, variationId: current.id, renderId: doc.saved!.renderId, fileName });
      setDownload({ busy: false });
    } catch (e) {
      setDownload({ busy: false, error: e instanceof Error ? e.message : "The PDF couldn't be made. Try again." });
    }
  }

  const { data: google } = useGoogleConnection(data.bid.organization_id ?? undefined);
  const [googleBusy, setGoogleBusy] = useState(false);
  const docOff = downloadBlock({ saved: doc.saved, running: !!doc.slot, status: mode, versionId: data.bid.current_version_id });
  async function runGoogleDoc() {
    if (!current || !doc.saved) return;
    // Opened before the wait, or the browser blocks it as a popup.
    const tab = window.open('', '_blank');
    setGoogleBusy(true);
    try {
      const url = await exportGoogleDoc({ proposalId: data.bid.id, variationId: current.id, renderId: doc.saved.renderId });
      if (tab) tab.location.href = url;
      else window.open(url, '_blank');
    } catch (e) {
      tab?.close();
      toast.error(e instanceof Error ? e.message : "The Google Doc couldn't be made. Try again.");
    } finally {
      setGoogleBusy(false);
    }
  }

  return (
    <>
      <EditorHeader
        title={data.bid.project_name || 'Proposal'}
        {...(status === 'Draft' ? { rename: (name: string) => rename.mutateAsync(name) } : {})}
        detail={[number, data.bid.client_company || data.bid.client_name].filter(Boolean).join(', ')}
        onBack={onBack}
        status={
          <StatusMenu
            proposalId={data.bid.id} status={status} sent={!!data.bid.submitted_at} versions={data.versions} currentVersionId={data.bid.current_version_id} variations={allVariations} currentId={current?.id} onSendAgain={checkAndSend}
            choices={variations.map(v => ({ id: v.id, label: nameOf(v.id)! }))}
            projectId={data.projectId} onChangeOrder={locked === 'won' && version ? () => setStartingCo(true) : undefined}
          />
        }
        download={{ busy: download.busy, off: signedPdf ? null : docOff, run: runDownload }}
        {...(google?.isConnected ? { googleDoc: { busy: googleBusy, off: docOff, run: () => void runGoogleDoc() } } : {})}
        send={isEditable(status) ? { again: status !== 'Draft' && !!data.bid.submitted_at, run: () => checkAndSend() } : undefined}
      />
      {co && (
        <ChangeOrderBar
          changeOrder={co} versionId={data.bid.current_version_id} unapplied={unapplied.length > 0}
          wasCents={wonSell(co.from_version_id)} nowCents={wonSell(data.bid.current_version_id)}
        />
      )}
      <StartChangeOrder proposalId={data.bid.id} open={startingCo} onClose={() => setStartingCo(false)} />
      {download.error && <p role="alert" className="border-b border-[var(--line)] px-4 py-2 text-sm text-red-600">{download.error}</p>}
      <TooltipProvider>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[75dvh_auto] overflow-y-auto overflow-x-hidden lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-1 lg:overflow-hidden">
          <section aria-label="Chat" className="min-h-0 border-[var(--line)] lg:border-r">
            <ChatPanel
              bid={data.bid}
              messages={data.messages}
              wording={data.wording}
              versions={data.versions}
              versionNumber={version?.number}
              documents={data.documents}
              fileNames={data.fileNames}
              filePaths={data.filePaths}
              lines={data.lines}
              quoteLabel={quoteLabel}
              nameOf={nameOf}
              variationId={current?.id}
              hasDocument={priceable}
              livePrice={priced}
              part={part}
              blocks={blocks}
              onPart={setPart}
              initialText={searchParams.get('ask') ?? undefined}
              sendIssues={sendIssues}
              unapplied={unapplied}
              locked={locked}
              onChangeOrder={version ? () => setStartingCo(true) : undefined}
              picker={picker}
              field={field}
            />
          </section>
          <section ref={preview} aria-label="Proposal preview" className="flex flex-col border-t border-[var(--line)] bg-[var(--accent-cream)] lg:min-h-0 lg:border-t-0">
            <PreviewBar
              bidId={data.bid.id} number={number} variations={variations} current={current} sellOf={sellOf} onPick={setPicked} onNew={locked ? undefined : startNew}
              versions={data.versions} versionId={data.bid.current_version_id}
            />
            {older && (
              <p className="flex items-start gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                <WarningCircle className="mt-0.5 h-4 w-4 shrink-0" weight="fill" aria-hidden />
                <span className="min-w-0 break-words">
                  {`${stillSigns(older, data.versions)}${others.length ? `, and ${others.length} more older ${others.length === 1 ? 'link is' : 'links are'} open` : ''}. Send again, or cancel the ${others.length ? 'links' : 'link'} in the ${status} menu, under Sent links.`}
                </span>
              </p>
            )}
            <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
              <PreviewPanel
                status={mode} bid={data.bid} doc={doc} variationId={current?.id} versionId={data.bid.current_version_id} versions={data.versions}
                hasLines={data.lines.some(l => l.variation_id === current?.id && !l.removed_at)} priced={priceable} active={send.opened === null}
                part={part} blocks={blocks} onPart={setPart} onBlocks={setBlocks}
                onAsk={() => field.current?.focus()}
              />
            </div>
          </section>
        </div>
      </TooltipProvider>
      <SendDialog
        key={`${send.from}:${send.round}`}
        bid={data.bid}
        versions={data.versions}
        options={options}
        variationId={send.variationId}
        onPick={variationId => setSend(s => ({ ...s, variationId }))}
        to={send.to}
        opened={send.opened}
        onClose={sent => setSend(s => ({ ...s, opened: null, looking: undefined, round: s.round + (sent ? 1 : 0) }))}
        onLook={look}
      />
    </>
  );
}
