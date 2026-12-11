/** Knowledge → Proposal Style: the org's proposal kit, its samples, one assistant turn, and confirmed writes. */

import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import type { AskTurn, ProposedAction } from '@shared/ask/run.ts';
import { setupActionErrors } from '@shared/proposal-setup/tools.ts';
import { MAX_SAMPLES, MAX_SAMPLE_BYTES } from '@shared/proposal-setup/prompt.ts';
import { nextProgress, type SetupEvent, type SetupProgress } from '@/lib/setupProgress';
import { withActivity, type ActionResult } from '@/services/aiActivityService';
import { changeLines, textChanges } from '@/lib/askActions';

export type { AskTurn, ProposedAction, SetupProgress };
export interface KitTerms { depositPct?: number; validityDays?: number; paymentTerms?: string }
export interface ProposalKit { rules_md: string; locked_blocks: Record<string, string>; terms: KitTerms; updated_at: string | null }
export interface KitSample { id: string; filename: string; created_at: string }

const BUCKET = 'proposal-kit-samples';
const EMPTY_KIT: ProposalKit = { rules_md: '', locked_blocks: {}, terms: {}, updated_at: null };

export async function fetchKit(orgId: string): Promise<{ kit: ProposalKit; samples: KitSample[] }> {
  const [k, s] = await Promise.all([
    supabase.from('proposal_kits').select('rules_md, locked_blocks, terms, updated_at').eq('organization_id', orgId).maybeSingle(),
    supabase.from('proposal_kit_samples').select('id, filename, created_at').eq('organization_id', orgId).order('created_at'),
  ]);
  if (k.error) throw k.error;
  if (s.error) throw s.error;
  const kit = k.data ? { ...k.data, locked_blocks: (k.data.locked_blocks ?? {}) as Record<string, string>, terms: (k.data.terms ?? {}) as KitTerms } : EMPTY_KIT;
  return { kit, samples: s.data ?? [] };
}

/** Stores PDFs under the org's folder (the bucket's RLS path rule) and records them as samples. One bad file doesn't stop the rest. */
export async function uploadSamples(orgId: string, files: File[], existing: number): Promise<{ added: KitSample[]; errors: string[] }> {
  const pdfs = files.filter(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  if (!pdfs.length) throw new Error('Drop your past proposals as PDFs.');
  if (existing + pdfs.length > MAX_SAMPLES) throw new Error(`Keep it to ${MAX_SAMPLES} samples; remove one first.`);
  const added: KitSample[] = [];
  const errors: string[] = [];
  for (const f of pdfs) {
    if (f.size > MAX_SAMPLE_BYTES) { errors.push(`${f.name} is over 10 MB.`); continue; }
    const path = `${orgId}/${crypto.randomUUID()}-${f.name.replace(/[^\w.-]+/g, '_')}`;
    const up = await supabase.storage.from(BUCKET).upload(path, f, { contentType: 'application/pdf' });
    if (up.error) { errors.push(`${f.name}: ${up.error.message}`); continue; }
    const { data, error } = await supabase.from('proposal_kit_samples')
      .insert({ organization_id: orgId, storage_path: path, filename: f.name, mime: 'application/pdf' })
      .select('id, filename, created_at').single();
    if (error) {
      await supabase.storage.from(BUCKET).remove([path]);
      errors.push(`${f.name}: ${error.message}`);
      continue;
    }
    added.push(data);
  }
  return { added, errors };
}

export interface PastSetupTurn { id: string; prompt: string; reply: string; actions: (ProposedAction & { state: string })[]; pending?: boolean }

// Longer than any edge function run, so an unanswered prompt older than this died and isn't waited on.
const PENDING_MS = 5 * 60 * 1000;

/** The org's earlier Proposal Style chat, oldest first: answered prompts with what became of each card, plus the newest one if it's still being answered. */
export async function fetchSetupHistory(orgId: string): Promise<PastSetupTurn[]> {
  const { data, error } = await supabase.from('ai_prompts')
    .select('id, prompt, reply, created_at, ai_actions(id, type, summary, params, state)')
    .eq('organization_id', orgId).eq('surface', 'proposal_style').eq('failed', false)
    .order('created_at', { ascending: false }).limit(41);
  if (error) throw error;
  return (data ?? [])
    .filter((p, i) => p.reply !== null || (i === 0 && Date.now() - new Date(p.created_at).getTime() < PENDING_MS))
    .slice(0, 40).reverse()
    .map(p => ({ id: p.id, prompt: p.prompt, reply: p.reply ?? '', pending: p.reply === null || undefined, actions: (p.ai_actions ?? []).map(a => ({ ...a, params: (a.params ?? {}) as Record<string, unknown> })) }));
}

/** One assistant turn, streamed: onProgress gets what is being written as it arrives. */
export async function askSetup(
  organizationId: string, history: { role: 'user' | 'assistant'; content: string }[], message: string,
  sampleIds: string[] = [], onProgress?: (p: SetupProgress) => void, firstLine = '',
): Promise<AskTurn> {
  const { data: { session } } = await supabase.auth.getSession();
  // invoke() buffers the whole body, so call the function directly to read it as it streams.
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/proposal-setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: import.meta.env.VITE_SUPABASE_ANON_KEY, Authorization: `Bearer ${session?.access_token ?? ''}` },
    body: JSON.stringify({ organizationId, history, message, sampleIds }),
  });
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? 'The assistant could not answer just now. Try again.');
  }
  let progress: SetupProgress = { line: firstLine, detail: '', raw: '' };
  let pending = '';
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const lines = (pending + value).split('\n');
    pending = lines.pop() ?? '';
    for (const line of lines) {
      if (!line) continue;
      const e = JSON.parse(line) as SetupEvent;
      if (e.type === 'done') return e.turn as AskTurn;
      if (e.type === 'error') throw new Error(e.error);
      progress = nextProgress(progress, e);
      onProgress?.(progress);
    }
  }
  throw new Error('The assistant stopped before answering. Try again.');
}

async function saveKit(orgId: string, patch: { rules_md?: string; locked_blocks?: Json; terms?: Json }) {
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase.from('proposal_kits')
    .upsert({ organization_id: orgId, ...patch, updated_by: user?.id ?? null, updated_at: new Date().toISOString() }, { onConflict: 'organization_id' });
  if (error) throw error;
}

type SetupResult = ActionResult & { message: string };
const STYLE = { href: '/knowledge/proposal-style', label: 'Proposal style' };
const num = (n: number | undefined, unit: string) => (n === undefined ? null : `${n}${unit}`);

/** Runs a confirmed card and logs it. params may carry the dealer's edits (e.g. edited rules). */
export const runSetupAction = (id: string, type: string, p: Record<string, unknown>, orgId: string): Promise<SetupResult> =>
  withActivity(id, () => run(type, p, orgId));

const LEARNED = '## Learned from edits';

/** A preference picked up in a proposal's chat, added to the saved rules under its own heading. */
export const rememberRule = (id: string, rule: string, orgId: string): Promise<SetupResult> =>
  withActivity(id, async () => {
    const { kit } = await fetchKit(orgId);
    const line = `- ${rule.trim()}`;
    const rules = kit.rules_md.includes(LEARNED) ? kit.rules_md.replace(LEARNED, `${LEARNED}\n${line}`) : `${kit.rules_md.trim()}\n\n${LEARNED}\n${line}`;
    return run('save_rules', { rules_md: rules }, orgId);
  });

/** Deletes a sample's row and its file; returns the filenames removed. */
export async function removeSample(orgId: string, id: string): Promise<string[]> {
  const { data, error } = await supabase.from('proposal_kit_samples').delete()
    .eq('organization_id', orgId).eq('id', id).select('storage_path, filename');
  if (error) throw error;
  if (!data?.length) throw new Error('That sample is already gone.');
  const rm = await supabase.storage.from(BUCKET).remove(data.map(d => d.storage_path));
  if (rm.error) throw new Error(`The sample is off the list, but its file could not be deleted: ${rm.error.message}`);
  return data.map(d => d.filename);
}

async function run(type: string, p: Record<string, unknown>, orgId: string): Promise<SetupResult> {
  const errors = setupActionErrors(type, p);
  if (errors.length) throw new Error(errors.join(' '));
  switch (type) {
    case 'save_rules': {
      const { kit } = await fetchKit(orgId);
      const rules = String(p.rules_md).trim();
      await saveKit(orgId, { rules_md: rules });
      return { ...STYLE, message: 'Rules saved.', changes: textChanges(kit.rules_md, rules) };
    }
    case 'save_locked_block': {
      // Merge into what is saved now, not what the page loaded: two cards may be confirmed back to back.
      const { kit } = await fetchKit(orgId);
      await saveKit(orgId, { locked_blocks: { ...kit.locked_blocks, [String(p.name)]: String(p.html) } });
      return { ...STYLE, message: `Saved the ${String(p.name)} text.`, changes: textChanges(kit.locked_blocks[String(p.name)] ?? '', String(p.html)) };
    }
    case 'set_terms': {
      const { kit } = await fetchKit(orgId);
      const terms: KitTerms = { ...kit.terms };
      if (p.depositPct !== undefined) terms.depositPct = p.depositPct as number;
      if (p.validityDays !== undefined) terms.validityDays = p.validityDays as number;
      if (p.paymentTerms !== undefined) terms.paymentTerms = String(p.paymentTerms).trim();
      await saveKit(orgId, { terms: terms as Json });
      return { ...STYLE, message: 'Terms saved.', changes: changeLines([
        ['Deposit', num(kit.terms.depositPct, '%'), num(terms.depositPct, '%')], ['Valid for', num(kit.terms.validityDays, ' days'), num(terms.validityDays, ' days')],
        ['Payment terms', kit.terms.paymentTerms, terms.paymentTerms],
      ]) };
    }
    case 'remove_sample': {
      const filenames = await removeSample(orgId, String(p.id));
      return { ...STYLE, message: 'Sample removed.', changes: filenames.map(f => `Sample removed: ${f}`) };
    }
    default:
      throw new Error(`"${type}" is not something I can save.`);
  }
}
