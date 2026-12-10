/** Knowledge → Proposal Style: the dealer sets up their proposal style by talking to an assistant. Members see it read-only. */

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChatLog, FileChip, type ChatTurn } from '@/components/features/assistant/ChatLog';
import { AskBox } from '@/components/features/dashboard/AskBox';
import { askSetup, fetchKit, removeSample, uploadSamples, type AskTurn, type KitSample, type ProposalKit, type SetupProgress } from '@/services/proposalSetupService';
import { KitView } from './KitView';
import { SetupActionCard } from './SetupActionCard';
import { toUserMessage } from '@/lib/userMessage';

type Turn = ChatTurn<Pick<AskTurn, 'actions'>>;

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
  const [turns, setTurns] = useState<Turn[]>([]);
  const [thinking, setThinking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // Uploaded and on file, waiting in the box for the dealer to add a note and send.
  const [attached, setAttached] = useState<KitSample[]>([]);
  const [progress, setProgress] = useState<SetupProgress | null>(null);
  const [reading, setReading] = useState(false);
  const nextId = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  // Samples dropped in this chat go with every turn, so later steps can still quote them.
  const chatSamples = useRef<string[]>([]);
  const busy = useRef(false);

  const samples = data?.samples ?? [];

  /** files: PDFs sent with this message, shown as chips; shown: the dealer's own words, when message adds to them. */
  async function send(message: string, files?: string[], shown?: string) {
    if (busy.current) return;
    busy.current = true;
    // Failed questions got no answer, so leaving them out keeps the history user/assistant pairs.
    const history = turns.filter(t => t.role === 'assistant' || !t.error).map(t => ({ role: t.role, content: withCards(t) }));
    const id = nextId.current++;
    setTurns(t => [...t, { id, role: 'user', content: message, files, shown }]);
    setThinking(true);
    setProgress(null);
    setReading(!!files);
    try {
      if (!organizationId) throw new Error('Your organization is still loading. Try again in a moment.');
      const turn = await askSetup(organizationId, history, message, chatSamples.current, setProgress);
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

  // Taking a chip out of the box deletes the sample: it was saved the moment it was attached.
  async function unattach(s: KitSample) {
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
    chatSamples.current = [...chatSamples.current, ...attached.map(s => s.id)];
    setAttached([]);
    send(`I added ${names.join(', ')}.${text ? `\n\n${text}` : ''}`, names, text);
  }

  function retry(turn: Turn) {
    setTurns(t => t.filter(x => x.id !== turn.id));
    if (turn.role === 'user') send(turn.content, turn.files, turn.shown);
  }

  // A saved or skipped card is the cue for the next step.
  function settled(a: AskTurn['actions'][number], saved: boolean) {
    if (saved && a.type === 'remove_sample') chatSamples.current = chatSamples.current.filter(id => id !== a.params.id);
    send(saved ? 'Saved.' : 'Skipped.');
  }

  async function addSamples(files: File[]) {
    if (!organizationId || uploading || thinking) return;
    setUploading(true);
    setUploadError(null);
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
    }
  }

  const header = (
    <div className="mb-4">
      <h2 className="text-lg font-medium text-[var(--content-header-text)]">Proposal Style</h2>
      <p className="text-sm text-[var(--content-muted-text)]">How your proposals are written: their layout, wording, locked text and terms.</p>
    </div>
  );

  if (error) return <div>{header}<p className="text-sm text-red-600">Could not load your proposal style: {toUserMessage((error as Error).message)}</p></div>;
  if (isLoading || !data) return <div>{header}<p className="text-sm text-[var(--content-muted-text)]">Loading…</p></div>;
  if (!canEdit) return <div className="min-h-0 flex-1 overflow-y-auto">{header}<KitView kit={data.kit} samples={samples} /></div>;

  const greeting: Turn = { id: -1, role: 'assistant', content: kitGreeting(data.kit, samples), actions: [] };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {header}
      {greeting.content !== EMPTY_GREETING && (
        <details className="mb-3 text-sm">
          <summary className="cursor-pointer text-[var(--brand-coral-ink)]">See what's saved</summary>
          <div className="mt-3 max-h-[50vh] overflow-y-auto rounded-lg border border-[var(--line)] p-4"><KitView kit={data.kit} samples={samples} /></div>
        </details>
      )}
      <ChatLog
        turns={[greeting, ...turns]}
        thinking={thinking}
        thinkingLine={progress?.line ?? (reading ? 'Reading your proposals…' : undefined)}
        thinkingLive={!!progress?.line}
        thinkingDetail={progress?.detail}
        width="max-w-5xl"
        onRetry={retry}
        renderExtras={t => t.actions.map((a, n) => (
          <SetupActionCard key={`${a.id}-${n}`} action={a} orgId={organizationId} samples={samples} onSettled={saved => settled(a, saved)} />
        ))}
      />
      <div className="mx-auto w-full max-w-5xl space-y-2">
        {samples.length > 0 && (
          <div className="px-2">
            <p className="mb-2 text-xs text-[var(--content-muted-text)]">Samples on file</p>
            <div className="flex flex-wrap gap-2">{samples.map(s => <FileChip key={s.id} name={s.filename} />)}</div>
          </div>
        )}
        {uploadError && <p className="px-2 text-sm text-red-600">{uploadError}</p>}
        <AskBox
          onAsk={ask}
          ready={attached.length > 0}
          header={attached.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-2">{attached.map(s => <FileChip key={s.id} name={s.filename} onRemove={() => unattach(s)} />)}</div>
          )}
          onFiles={addSamples}
          thinking={thinking}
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
