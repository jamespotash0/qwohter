/** A change the setup assistant proposed to the proposal style. Nothing is saved until the dealer clicks Save. */

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FileX, Handshake, ListChecks, Notebook, type Icon } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { ActionFrame } from '@/components/features/assistant/ActionFrame';
import { AskMarkdown } from '@/components/features/dashboard/AskMarkdown';
import { setupActionErrors } from '@shared/proposal-setup/tools.ts';
import { runSetupAction, type KitSample, type ProposedAction } from '@/services/proposalSetupService';
import { LockedPreview, TermsList } from './KitView';

const ICONS: Record<string, Icon> = { save_rules: Notebook, save_locked_block: Handshake, set_terms: ListChecks, remove_sample: FileX };

interface Props { action: ProposedAction; orgId: string | undefined; samples: KitSample[] }

export function SetupActionCard({ action, orgId, samples }: Props) {
  const qc = useQueryClient();
  const [state, setState] = useState<'open' | 'editing' | 'running' | 'done' | 'cancelled'>('open');
  const [rules, setRules] = useState(String(action.params.rules_md ?? ''));
  const [done, setDone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const p = action.type === 'save_rules' ? { ...action.params, rules_md: rules } : action.params;
  const problems = setupActionErrors(action.type, p);

  async function save() {
    setError(null);
    if (!orgId) return setError('Your organization is still loading. Try again in a moment.');
    setState('running');
    try {
      setDone(await runSetupAction(action.type, p, orgId));
      setState('done');
      qc.invalidateQueries({ queryKey: ['proposal-kit', orgId] });
    } catch (e) {
      setState('open');
      const message = (e as { message?: unknown } | null)?.message;
      setError(typeof message === 'string' && message ? message : "That didn't save. Try again?");
    }
  }

  if (state === 'cancelled') return <p className="text-sm text-[var(--content-muted-text)]">Cancelled: {action.summary}</p>;

  const sample = samples.find(s => s.id === action.params.id);
  return (
    <ActionFrame icon={ICONS[action.type] ?? Notebook} summary={action.summary}>
      {action.type === 'save_rules' && (state === 'editing'
        ? <Textarea value={rules} onChange={e => setRules(e.target.value)} rows={16} className="font-mono text-[13px]" aria-label="Proposal rules" />
        : <div className="max-h-96 overflow-y-auto"><AskMarkdown text={rules} /></div>)}
      {action.type === 'save_locked_block' && (
        <LockedPreview name={String(action.params.name ?? '')} html={String(action.params.html ?? '')} />
      )}
      {action.type === 'set_terms' && <TermsList terms={action.params} />}
      {action.type === 'remove_sample' && (
        <p className="text-sm text-[var(--content-header-text)]">{sample ? sample.filename : 'A sample that is no longer on file.'}</p>
      )}

      {state === 'done' ? (
        <p className="mt-3 text-sm text-[var(--content-header-text)]">{done}</p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={save} disabled={state === 'running' || problems.length > 0}>
            {state === 'running' ? 'Saving…' : action.type === 'remove_sample' ? 'Remove' : 'Save'}
          </Button>
          {action.type === 'save_rules' && state !== 'editing' && (
            <Button size="sm" variant="outline" onClick={() => setState('editing')} disabled={state === 'running'}>Edit</Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setState('cancelled')} disabled={state === 'running'}>Cancel</Button>
        </div>
      )}
      {problems.length > 0 && state !== 'done' && <p className="mt-2 text-sm text-red-600">{problems.join(' ')}</p>}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </ActionFrame>
  );
}
