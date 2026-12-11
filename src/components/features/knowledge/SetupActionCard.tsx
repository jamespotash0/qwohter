/** A change the setup assistant proposed to the proposal style. Nothing is saved until the dealer clicks Save. */

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import DOMPurify from 'dompurify';
import { useQueryClient } from '@tanstack/react-query';
import { FileX, Handshake, ListChecks, Notebook, type Icon } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ActionFrame } from '@/components/features/assistant/ActionFrame';
import { AskMarkdown } from '@/components/features/dashboard/AskMarkdown';
import { LOCKED_TAGS, setupActionErrors } from '@shared/proposal-setup/tools.ts';
import { runSetupAction, type KitSample, type ProposedAction } from '@/services/proposalSetupService';
import { LockedPreview, TermsList } from './KitView';
import { toUserMessage } from '@/lib/userMessage';

const TERM_FIELDS = [
  { key: 'depositPct', label: 'Deposit %', number: true },
  { key: 'validityDays', label: 'Valid for (days)', number: true },
  { key: 'paymentTerms', label: 'Payment terms', number: false },
] as const;
type TermKey = (typeof TERM_FIELDS)[number]['key'];

// Blank fields are left out, so the save keeps what is already set for them.
function termsParams(draft: Record<TermKey, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of TERM_FIELDS) {
    const v = draft[f.key].trim();
    if (v) out[f.key] = f.number ? Number(v) : v;
  }
  return out;
}

// Long drafts start clipped so a card doesn't fill the chat.
function ShowMore({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  useLayoutEffect(() => { if (box.current && !open) setOver(box.current.scrollHeight > box.current.clientHeight + 1); }, [children, open]);
  return (
    <div>
      <div ref={box} className={open ? '' : `max-h-40 overflow-hidden ${over ? '[mask-image:linear-gradient(to_bottom,black_60%,transparent)]' : ''}`}>{children}</div>
      {(over || open) && <MoreButton open={open} onClick={() => setOpen(o => !o)} />}
    </div>
  );
}

const MoreButton = ({ open, onClick }: { open: boolean; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="mt-1 text-sm font-medium text-[var(--content-muted-text)] underline-offset-2 hover:text-[var(--content-header-text)] hover:underline">
    {open ? 'Show less' : 'Show more'}
  </button>
);

// Edited text keeps to the tags locked text allows, so pasting from Word can't break the save.
const cleanLocked = (html: string) => DOMPurify.sanitize(html, { ALLOWED_TAGS: [...LOCKED_TAGS], ALLOWED_ATTR: [] });

const ICONS: Record<string, Icon> = { save_rules: Notebook, save_locked_block: Handshake, set_terms: ListChecks, remove_sample: FileX };

interface Props {
  action: ProposedAction; orgId: string | undefined; samples: KitSample[];
  /** Saved: the chat moves on to the next step. */
  onSettled?: (saved: boolean) => void;
}

export function SetupActionCard({ action, orgId, samples, onSettled }: Props) {
  const qc = useQueryClient();
  const [state, setState] = useState<'open' | 'editing' | 'running' | 'done'>('open');
  const [rules, setRules] = useState(String(action.params.rules_md ?? ''));
  const [tall, setTall] = useState(false);
  // The editor is seeded once and then owns its text; re-rendering its HTML would move the cursor.
  const [startHtml] = useState(() => cleanLocked(String(action.params.html ?? '')));
  const [html, setHtml] = useState(startHtml);
  const [error, setError] = useState<string | null>(null);
  const [terms, setTerms] = useState(() =>
    Object.fromEntries(TERM_FIELDS.map(f => [f.key, action.params[f.key] === undefined ? '' : String(action.params[f.key])])) as Record<TermKey, string>);
  const editable = action.type !== 'remove_sample';
  const p = action.type === 'save_rules' ? { ...action.params, rules_md: rules }
    : action.type === 'save_locked_block' ? { ...action.params, html }
    : action.type === 'set_terms' ? termsParams(terms) : action.params;
  const problems = setupActionErrors(action.type, p);

  async function save() {
    setError(null);
    if (!orgId) return setError('Your organization is still loading. Try again in a moment.');
    setState('running');
    try {
      await runSetupAction(action.id, action.type, p, orgId);
      setState('done');
      qc.invalidateQueries({ queryKey: ['proposal-kit', orgId] });
      onSettled?.(true);
    } catch (e) {
      setState('open');
      const message = (e as { message?: unknown } | null)?.message;
      setError(typeof message === 'string' && message ? toUserMessage(message) : "That didn't save. Try again?");
    }
  }

  const sample = samples.find(s => s.id === action.params.id);
  // Rules open with their own heading, so a label above them says it twice.
  return (
    <ActionFrame icon={ICONS[action.type] ?? Notebook} summary={action.type === 'save_rules' ? undefined : action.summary}>
      {action.type === 'save_rules' && (state === 'editing'
        ? <Textarea value={rules} onChange={e => setRules(e.target.value)} rows={16} className="font-mono text-[13px]" aria-label="Proposal rules" />
        : <ShowMore><AskMarkdown text={rules} /></ShowMore>)}
      {action.type === 'save_locked_block' && (state === 'editing' ? (
        <div contentEditable suppressContentEditableWarning role="textbox" aria-multiline aria-label={String(action.params.name ?? 'Locked text')}
          className="min-h-32 rounded-md border border-[var(--line)] bg-white px-3 py-2 text-sm leading-6 text-[#2a2828] outline-none focus:ring-2 focus:ring-[var(--ring)] [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-6"
          dangerouslySetInnerHTML={{ __html: startHtml }}
          onInput={e => setHtml(cleanLocked(e.currentTarget.innerHTML))} />
      ) : (
        // Sandboxed with no scripts, so its height can't be measured: a fixed short and tall size.
        <div>
          <LockedPreview name={String(action.params.name ?? '')} html={html} height={tall ? 'h-96' : 'h-32'} />
          <MoreButton open={tall} onClick={() => setTall(t => !t)} />
        </div>
      ))}
      {action.type === 'set_terms' && (state === 'editing' ? (
        <div className="grid gap-2 sm:grid-cols-3">
          {TERM_FIELDS.map(f => (
            <label key={f.key} className="space-y-1 text-sm text-[var(--content-muted-text)]">
              <span>{f.label}</span>
              <Input value={terms[f.key]} inputMode={f.number ? 'decimal' : undefined}
                onChange={e => setTerms(t => ({ ...t, [f.key]: e.target.value }))} />
            </label>
          ))}
        </div>
      ) : <TermsList terms={p} />)}
      {action.type === 'remove_sample' && (
        <p className="text-sm text-[var(--content-header-text)]">{sample ? sample.filename : 'A sample that is no longer on file.'}</p>
      )}

      {state === 'done' ? (
        <p className="mt-3 text-sm text-[var(--content-muted-text)]">Saved</p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={save} disabled={state === 'running' || problems.length > 0}>
            {state === 'running' ? 'Saving…' : action.type === 'remove_sample' ? 'Remove' : 'Save'}
          </Button>
          {editable && state !== 'editing' && (
            <Button size="sm" variant="outline" onClick={() => setState('editing')} disabled={state === 'running'}>Edit</Button>
          )}
        </div>
      )}
      {problems.length > 0 && state !== 'done' && <p className="mt-2 text-sm text-red-600">{problems.join(' ')}</p>}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </ActionFrame>
  );
}
