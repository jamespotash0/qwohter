/** Knowledge → Proposal Style: the dealer sets up their proposal style by talking to an assistant. Members see it read-only. */

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChatLog, FileChip, type ChatTurn } from '@/components/features/assistant/ChatLog';
import { AskBox } from '@/components/features/dashboard/AskBox';
import { askSetup, fetchKit, fetchSetupHistory, removeSample, uploadSamples, type AskTurn, type KitSample, type PastSetupTurn, type ProposalKit, type SetupProgress } from '@/services/proposalSetupService';
import { Link } from 'react-router-dom';
import { ArrowLeft, BookOpenText, CaretDown, Files } from '@phosphor-icons/react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { KitView } from './KitView';
import { SetupActionCard } from './SetupActionCard';
import { toUserMessage } from '@/lib/userMessage';

// past: what became of an earlier session's cards; they show as a line, not a live card.
type Turn = ChatTurn<Pick<AskTurn, 'actions'> & { past?: PastSetupTurn['actions'] }>;

const OUTCOME: Record<string, string> = { done: 'Saved', cancelled: 'Skipped', failed: "Didn't save" };
// Uploads were sent as "I added a.pdf, b.pdf." plus any note, so they come back as chips.
const UPLOAD = /^I added (.+?)\.(?:\n\n([\s\S]*))?$/;

// The last unanswered cards come back live, so a reload doesn't lose a draft; older unanswered ones were superseded.
function pastTurns(history: PastSetupTurn[]): Turn[] {
  const open = history.map(p => p.actions.some(a => a.state === 'proposed')).lastIndexOf(true);
  return history.flatMap((p, i): Turn[] => {
    const m = p.prompt.match(UPLOAD);
    const cue = CUES.includes(p.prompt);
    const live = i === open ? p.actions.filter(a => a.state === 'proposed') : [];
    return [
      m ? { id: -1000 - 2 * i, role: 'user', content: p.prompt, files: (m[1] ?? '').split(', '), shown: m[2] ?? '' }
        : { id: -1000 - 2 * i, role: 'user', content: p.prompt, shown: cue ? '' : undefined },
      ...(p.pending ? [] : [{ id: -1001 - 2 * i, role: 'assistant', content: p.reply, actions: live, past: p.actions.filter(a => a.state !== 'proposed') } as Turn]),
    ];
  });
}

// Sent when a card is saved or skipped: the click is the message, so no bubble shows.
const CUES = ['Saved.', 'Skipped.'];

const EMPTY_GREETING = "Upload a few of your past quotes and I'll learn how you write them — or just tell me how you like them laid out.";

// An unsaved draft lives only in its card, so the model sees its own cards on the next turn. Capped at the server's limit.
const withCards = (t: Turn) => (t.role === 'user' ? t.content : [t.content, ...t.actions.map(a => `(Card shown: ${a.type}, ${a.summary})\n${JSON.stringify(a.params)}`)].join('\n\n').slice(0, 20000));

/** The opening line: what is saved, in two or three lines, and an offer to change it. */
function kitGreeting(kit: ProposalKit, samples: KitSample[]): string {
  const blocks = Object.keys(kit.locked_blocks);
  const t = kit.terms;
  if (!kit.rules_md && !blocks.length && !Object.keys(t).length) return EMPTY_GREETING;
  const sections = (kit.rules_md.match(/^## /gm) ?? []).length;
  const terms = [
    t.depositPct !== undefined && `${t.depositPct}% deposit`,
    t.validityDays !== undefined && `valid ${t.validityDays} days`,
    t.paymentTerms,
  ].filter(Boolean).join(', ');
  const lines = [
    `${kit.rules_md ? `Your proposal rules are saved (${sections} sections).` : 'No proposal rules yet.'} ${samples.length} sample${samples.length === 1 ? '' : 's'} on file.`,
    [blocks.length && `Locked text: ${blocks.join(', ')}.`, terms && `Terms: ${terms}.`].filter(Boolean).join(' '),
    'Want to change anything? Tell me, or drop more samples.',
  ];
  return lines.filter(Boolean).join('\n');
}

export function ProposalStyle({ organizationId, canEdit }: { organizationId: string | undefined; canEdit: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ['proposal-kit', organizationId],
    queryFn: () => fetchKit(organizationId!),
    enabled: !!organizationId,
    // The cache is persisted to localStorage; always refetch so a reload right after Save shows it.
    staleTime: 0,
  });
  // Fetched once per visit: turns sent on this page are logged too and would otherwise show twice.
  const { data: history = [] } = useQuery({
    queryKey: ['proposal-style-history', organizationId],
    queryFn: () => fetchSetupHistory(organizationId!),
    enabled: !!organizationId,
    staleTime: Infinity,
    refetchOnMount: 'always',
    // A turn sent before the dealer left is still running on the server: check until its reply lands.
    refetchInterval: q => (q.state.data?.at(-1)?.pending ? 3000 : false),
  });
  const earlier = pastTurns(history);
  const waiting = !!history.at(-1)?.pending;
  const [turns, setTurns] = useState<Turn[]>([]);
  const [thinking, setThinking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // Uploaded and on file, waiting in the box for the dealer to add a note and send.
  const [attached, setAttached] = useState<KitSample[]>([]);
  // Names of files still uploading, shown in the box straight away.
  const [pending, setPending] = useState<string[]>([]);
  const [progress, setProgress] = useState<SetupProgress | null>(null);
  const nextId = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  const busy = useRef(false);

  const samples = data?.samples ?? [];

  /** files: PDFs sent with this message, shown as chips; shown: the dealer's own words, when message adds to them. */
  async function send(message: string, files?: string[], shown?: string, extraIds: string[] = []) {
    if (busy.current || waiting) return;
    busy.current = true;
    // Failed questions got no answer, so leaving them out keeps the history user/assistant pairs.
    // Earlier sessions go too, so the assistant picks up where the dealer left off; the server keeps the latest.
    const sent = [...earlier, ...turns].filter(t => t.role === 'assistant' || !t.error).map(t => ({ role: t.role, content: withCards(t) }));
    const id = nextId.current++;
    setTurns(t => [...t, { id, role: 'user', content: message, files, shown }]);
    setThinking(true);
    // The first step, so it stays in the list once the next one starts.
    const firstLine = files ? 'Analyzing your files…' : CUES.includes(message) ? 'Getting the next part ready…' : 'Thinking that over…';
    setProgress({ line: firstLine, detail: '', raw: '' });
    try {
      if (!organizationId) throw new Error('Your organization is still loading. Try again in a moment.');
      // Every sample on file goes with every turn (cached), so a later visit can still quote them.
      const ids = [...new Set([...samples.map(s => s.id), ...extraIds])];
      const turn = await askSetup(organizationId, sent, message, ids, setProgress, firstLine);
      setTurns(t => [...t, { id: nextId.current++, role: 'assistant', content: turn.reply || 'Here is what I have.', actions: turn.actions ?? [] }]);
    } catch (e) {
      const err = e instanceof Error ? toUserMessage(e.message) : "I couldn't answer that just now.";
      setTurns(t => t.map(x => (x.id === id ? { ...x, error: err } : x)));
    } finally {
      busy.current = false;
      setThinking(false);
      setProgress(null);
    }
  }

  // Samples are saved the moment they're attached, so taking one out of the box deletes it too.
  async function removeFile(s: KitSample) {
    if (!organizationId) return;
    setAttached(a => a.filter(x => x.id !== s.id));
    try {
      await removeSample(organizationId, s.id);
    } catch (e) {
      setUploadError(toUserMessage(e instanceof Error ? e.message : `${s.filename} could not be removed.`));
    }
    qc.invalidateQueries({ queryKey: ['proposal-kit', organizationId] });
  }

  // Attached files go with whatever the dealer typed; the model is told their names either way.
  function ask(text: string) {
    if (!attached.length) { send(text); return; }
    const names = attached.map(s => s.filename);
    const ids = attached.map(s => s.id);
    setAttached([]);
    send(`I added ${names.join(', ')}.${text ? `\n\n${text}` : ''}`, names, text, ids);
  }

  function retry(turn: Turn) {
    setTurns(t => t.filter(x => x.id !== turn.id));
    if (turn.role === 'user') send(turn.content, turn.files, turn.shown);
  }

  // A saved or skipped card is the cue for the next step.
  function settled(saved: boolean) {
    send(saved ? 'Saved.' : 'Skipped.', undefined, '');
  }

  async function addSamples(files: File[]) {
    if (!organizationId || uploading || thinking || waiting) return;
    setUploading(true);
    setUploadError(null);
    setPending(files.filter(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)).map(f => f.name));
    try {
      const { added, errors } = await uploadSamples(organizationId, files, samples.length);
      // Some files may have landed even when another failed.
      qc.invalidateQueries({ queryKey: ['proposal-kit', organizationId] });
      if (errors.length) setUploadError(errors.join(' '));
      if (added.length) setAttached(a => [...a, ...added]);
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : 'Those files did not upload.');
    } finally {
      setUploading(false);
      setPending([]);
    }
  }

  const header = (
    <div className="mb-4 flex items-center gap-2">
      <Button asChild variant="ghost" size="icon" className="-ml-2 h-10 w-10 shrink-0">
        <Link to="/knowledge" aria-label="Back to Knowledge" title="Back to Knowledge"><ArrowLeft className="h-5 w-5" /></Link>
      </Button>
      <h1 className="text-2xl font-semibold leading-10 text-[var(--content-header-text)]">Proposal Style</h1>
    </div>
  );

  if (error) return <div>{header}<p className="text-sm text-red-600">Could not load your proposal style: {toUserMessage((error as Error).message)}</p></div>;
  if (isLoading || !data) return <div>{header}<p className="text-sm text-[var(--content-muted-text)]">Loading…</p></div>;
  if (!canEdit) return <div className="min-h-0 flex-1 overflow-y-auto">{header}<KitView kit={data.kit} samples={samples} /></div>;

  // A file waiting in the box shows there, not twice.
  const onFile = samples.filter(s => !attached.some(a => a.id === s.id));
  const greeting: Turn = { id: -1, role: 'assistant', content: kitGreeting(data.kit, samples), actions: [] };
  // The empty-style invitation only opens a fresh chat; mid-conversation it reads as a reset.
  const opening = earlier.length && greeting.content === EMPTY_GREETING ? [] : [greeting];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-start justify-between gap-4">
        {header}
        {greeting.content !== EMPTY_GREETING && (
          // Beside the chat, so the saved style can be read while changing it.
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline" size="sm" className="shrink-0 gap-2"><BookOpenText className="h-4 w-4" />Current style</Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[560px] overflow-y-auto sm:max-w-[560px]">
              <SheetHeader className="mb-4"><SheetTitle>Current style</SheetTitle></SheetHeader>
              <KitView kit={data.kit} samples={samples} />
            </SheetContent>
          </Sheet>
        )}
      </div>
      <ChatLog
        turns={[...earlier, ...opening, ...turns]}
        thinking={thinking || waiting}
        thinkingLine={progress?.line || (waiting ? 'Still working on this…' : undefined)}
        thinkingSteps={progress?.steps}
        thinkingLive={!!progress?.line}
        thinkingDetail={progress?.detail}
        width="max-w-5xl"
        onRetry={retry}
        renderExtras={t => (<>
          {t.past?.map((a, n) => (
            <p key={n} className="text-xs text-[var(--content-muted-text)] opacity-70">{OUTCOME[a.state] ?? 'Not saved'}: {a.summary}</p>
          ))}
          {t.actions.map((a, n) => (
            <SetupActionCard key={`${a.id}-${n}`} action={a} orgId={organizationId} samples={samples} onSettled={settled} />
          ))}
        </>)}
      />
      <div className="mx-auto w-full max-w-5xl space-y-2">
        {onFile.length > 0 && (
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" className="ml-2 inline-flex items-center gap-1.5 rounded-[var(--radius-menu-item)] px-2 py-1 text-sm text-[var(--content-muted-text)] hover:bg-gray-100 hover:text-[var(--content-header-text)]">
                <Files className="h-4 w-4" />
                Samples ({onFile.length})
                <CaretDown className="h-3.5 w-3.5" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 p-2">
              <div className="flex flex-col gap-2">{onFile.map(s => <FileChip key={s.id} name={s.filename} onRemove={() => removeFile(s)} />)}</div>
            </PopoverContent>
          </Popover>
        )}
        {uploadError && <p className="px-2 text-sm text-red-600">{uploadError}</p>}
        <AskBox
          onAsk={ask}
          ready={attached.length > 0}
          header={(attached.length > 0 || pending.length > 0) && (
            <div className="mb-3 flex flex-wrap gap-2">
              {attached.map(s => <FileChip key={s.id} name={s.filename} onRemove={() => removeFile(s)} />)}
              {pending.map((n, i) => <FileChip key={`pending-${i}`} name={n} loading />)}
            </div>
          )}
          onFiles={addSamples}
          thinking={thinking || waiting}
          uploading={uploading && !thinking}
          picker={picker}
          placeholder="Tell me how you like your proposals, or drop past ones"
          attachLabel="Add past proposals (PDF)"
          attachHint="PDFs of proposals you've sent before"
          accept="application/pdf"
        />
      </div>
    </div>
  );
}
