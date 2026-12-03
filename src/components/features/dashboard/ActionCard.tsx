/** One action the assistant proposed. Nothing runs until the dealer clicks Confirm. */

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChatCircleDots, CheckSquare, EnvelopeSimple, FilePlus, Lightning, Trophy, type Icon } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { bidKeys } from '@/hooks/queries/useBids';
import { bidChatHref, runAction, type ActionOutcome, type ProposedAction } from '@/services/askService';

const LABELS: Record<string, string> = {
  name: 'Name', title: 'Title', due: 'Due', status: 'Mark as', instruction: 'Tell the proposal chat',
  to: 'To', subject: 'Subject', body: 'Body',
};

const ICONS: Record<string, Icon> = {
  create_bid: FilePlus, create_task: CheckSquare, set_bid_status: Trophy, draft_email: EnvelopeSimple, open_bid_chat: ChatCircleDots,
};

// Ids mean nothing to the dealer; the summary already names the record.
const shown = (params: Record<string, unknown>) =>
  Object.entries(params).filter(([k, v]) => !k.endsWith('_id') && typeof v === 'string' && v.trim());

export function ActionCard({ action, orgId }: { action: ProposedAction; orgId: string | undefined }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [state, setState] = useState<'open' | 'running' | 'done' | 'cancelled'>('open');
  const [outcome, setOutcome] = useState<ActionOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const p = action.params ?? {};
  const isEmail = action.type === 'draft_email';
  const ActionIcon = ICONS[action.type] ?? Lightning;

  async function confirm() {
    setError(null);
    try {
      if (action.type === 'open_bid_chat') return navigate(bidChatHref(p));
      if (!orgId) throw new Error('Your organization is still loading. Try again in a moment.');
      setState('running');
      setOutcome(await runAction(action, orgId));
      setState('done');
      qc.invalidateQueries({ queryKey: bidKeys.all });
    } catch (e) {
      setState('open');
      // Some services throw the raw Supabase error, which is not an Error instance.
      const message = (e as { message?: unknown } | null)?.message;
      setError(typeof message === 'string' && message ? message : "That didn't go through. Try again?");
    }
  }

  async function copy() {
    setError(null);
    try {
      await navigator.clipboard.writeText(`Subject: ${String(p.subject ?? '')}\n\n${String(p.body ?? '')}`);
      setCopied(true);
    } catch {
      setError("I couldn't copy that. Select the text and copy it yourself.");
    }
  }

  const mailto = `mailto:${encodeURIComponent(String(p.to ?? ''))}?subject=${encodeURIComponent(String(p.subject ?? ''))}&body=${encodeURIComponent(String(p.body ?? ''))}`;

  if (state === 'cancelled') {
    return <p className="text-sm text-[var(--content-muted-text)]">Cancelled: {action.summary}</p>;
  }

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--line)] bg-white dark:bg-gray-900">
      <div className="flex items-center gap-2 border-b border-[var(--line)] bg-[var(--accent-cream)] px-4 py-2.5 dark:bg-white/5">
        <ActionIcon className="h-4 w-4 shrink-0 text-[var(--brand-coral-ink)]" weight="bold" aria-hidden />
        <p className="font-medium text-[var(--content-header-text)]">{action.summary}</p>
      </div>
      <div className="p-4">
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          {shown(p).map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-[var(--content-muted-text)]">{LABELS[k] ?? k}</dt>
              <dd className="whitespace-pre-wrap text-[var(--content-header-text)]">{String(v)}</dd>
            </div>
          ))}
        </dl>

        {state === 'done' && outcome ? (
          <p className="mt-3 text-sm">
            {outcome.message}{' '}
            <Link to={outcome.href} className="font-medium text-[var(--brand-coral-ink)] underline-offset-2 hover:underline">
              {outcome.label}
            </Link>
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {isEmail ? (
              <>
                <Button size="sm" asChild>
                  <a href={mailto}>Open in mail</a>
                </Button>
                <Button size="sm" variant="outline" onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>
              </>
            ) : (
              <Button size="sm" onClick={confirm} disabled={state === 'running'}>
                {state === 'running' ? 'Working…' : 'Confirm'}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setState('cancelled')} disabled={state === 'running'}>
              {isEmail ? 'Dismiss' : 'Cancel'}
            </Button>
          </div>
        )}
        {isEmail && <p className="mt-2 text-xs text-[var(--content-muted-text)]">I won't send anything — copy it or open it in your mail app.</p>}
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}
