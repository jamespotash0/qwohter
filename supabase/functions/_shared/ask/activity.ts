// The AI activity log: each prompt is written before the model runs, then its reply and proposed actions.
// A logging failure never blocks an answer; it is reported in the function's logs.
import type { AskTurn } from './run.ts';

// deno-lint-ignore no-explicit-any
type Client = any;
export type PromptEntry = { org: string; userId: string; prompt: string } &
  ({ surface: 'dashboard' | 'proposal_style' | 'knowledge' } | { surface: 'document'; proposalId: string; variationId?: string });

/** Returns the entry's id, or null when it could not be written. admin = service-role client; userId = the verified user. */
export async function logPrompt(admin: Client, e: PromptEntry): Promise<string | null> {
  const { data: who } = await admin.from('profiles').select('full_name, email').eq('id', e.userId).maybeSingle();
  const { data, error } = await admin.from('ai_prompts').insert({
    organization_id: e.org, user_id: e.userId, user_name: who?.full_name || who?.email || null, surface: e.surface, prompt: e.prompt,
    ...(e.surface === 'document' ? { proposal_id: e.proposalId, variation_id: e.variationId ?? null } : {}),
  }).select('id').single();
  if (error) console.error('[ai-activity] prompt not recorded', error.message);
  return data?.id ?? null;
}

/** Saves the reply and actions. Actions come back with their log row's id, which the app reports the outcome against. */
export async function logTurn(admin: Client, promptId: string | null, turn: AskTurn): Promise<AskTurn> {
  if (!promptId) return turn;
  const { error } = await admin.from('ai_prompts').update({ reply: turn.reply }).eq('id', promptId);
  if (error) console.error('[ai-activity] reply not recorded', error.message);
  if (!turn.actions.length) return turn;
  const logged = turn.actions.map((a) => ({ ...a, id: crypto.randomUUID() as string }));
  const { error: actionError } = await admin.from('ai_actions').insert(
    logged.map((a) => ({ id: a.id, prompt_id: promptId, type: a.type, summary: a.summary, params: a.params })));
  if (actionError) {
    console.error('[ai-activity] actions not recorded', actionError.message);
    return turn;
  }
  return { ...turn, actions: logged };
}

/** A document edit's result: the proposal_renders row it made, or null when nothing changed. remember: a rule to offer for every proposal. */
export async function logDocument(admin: Client, promptId: string | null, renderId: string | null, reply?: string, remember?: string): Promise<void> {
  if (!promptId) return;
  const { error } = await admin.from('ai_prompts').update({ render_id: renderId, ...(reply ? { reply } : {}) }).eq('id', promptId);
  if (error) console.error('[ai-activity] document not recorded', error.message);
  if (!remember) return;
  const { error: actionError } = await admin.from('ai_actions').insert({ prompt_id: promptId, type: 'remember_rule', summary: remember, params: { rule: remember } });
  if (actionError) console.error('[ai-activity] rule not recorded', actionError.message);
}

export async function logFailed(admin: Client, promptId: string | null): Promise<void> {
  if (!promptId) return;
  const { error } = await admin.from('ai_prompts').update({ failed: true }).eq('id', promptId);
  if (error) console.error('[ai-activity] failure not recorded', error.message);
}

/** "Friday 2026-12-04, 15:12 (America/New_York)": the person's own clock, so "Friday" and "tomorrow" land right. */
export function localNow(timeZone: unknown, at = new Date()): { date: string; text: string } {
  const read = (tz: string) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(at).map((x) => [x.type, x.value]));
    const date = `${p.year}-${p.month}-${p.day}`;
    return { date, text: `${p.weekday} ${date}, ${p.hour}:${p.minute} (${tz})` };
  };
  // Caller-supplied: an unknown zone throws, and only a real zone's name may reach the prompt.
  try { return read(typeof timeZone === 'string' && timeZone ? timeZone : 'UTC'); } catch { return read('UTC'); }
}
