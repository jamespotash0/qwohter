/** AI activity: reports what became of each proposed action, and reads it back for Settings and a proposal's History. */

import { supabase } from '@/integrations/supabase/client';
import type { Priced } from '@shared/bid/types.ts';

export type AiActionState = 'proposed' | 'confirmed' | 'done' | 'failed' | 'cancelled';
export interface AiActivityAction {
  id: string; type: string; summary: string; state: AiActionState; changes: string[];
  href?: string | null; label?: string | null;
  /** Who applied a price change, which can be someone other than the person who asked. */
  by?: string | null;
}
export type AiSurface = 'dashboard' | 'proposal_style' | 'proposal' | 'document' | 'knowledge';
export interface AiActivityEntry {
  id: string; surface: AiSurface; user_id: string | null; user_name: string;
  prompt: string; reply: string | null; failed: boolean; created_at: string;
  proposal_id: string | null; proposal_label: string | null; actions: AiActivityAction[];
}
/** What a confirmed action did, as the log shows it. */
export interface ActionResult { changes: string[]; href?: string; label?: string }

export const AI_ACTIVITY_PAGE = 30;

export interface AiActivityFilter { userId?: string; surface?: AiSurface; changesOnly?: boolean; from?: string }

/** Owners and admins only; the database returns nothing to anyone else. */
export async function fetchAiActivity(orgId: string, f: AiActivityFilter, before?: string): Promise<AiActivityEntry[]> {
  const { data, error } = await supabase.rpc('list_ai_activity', {
    p_org: orgId, p_user: f.userId, p_surface: f.surface, p_changes_only: f.changesOnly ?? false, p_from: f.from, p_before: before, p_limit: AI_ACTIVITY_PAGE,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as AiActivityEntry[];
}

export interface ProposalHistoryEntry {
  id: string; source: 'chat' | 'dashboard' | 'document'; user_name: string;
  /** Null for dashboard changes: those prompts stay with owners and admins. */
  prompt: string | null;
  state: 'proposed' | 'applied' | 'rejected' | 'failed' | null; version_number: number | null; totals: Priced | null;
  changes: string[]; applied_by: string | null; created_at: string;
  /** The document a wording change made (proposal_renders.version). */
  document_version: number | null;
}

export async function fetchProposalHistory(proposalId: string): Promise<ProposalHistoryEntry[]> {
  const { data, error } = await supabase.rpc('proposal_ai_history', { p_proposal: proposalId });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as ProposalHistoryEntry[];
}

// The server swaps in the log row's id; a model-made id means the action was not logged, so there is nothing to report.
const isLogged = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

async function decide(id: string, state: AiActionState, r?: ActionResult) {
  if (!isLogged(id)) return;
  const { error } = await supabase.rpc('decide_ai_action', { p_id: id, p_state: state, p_changes: r?.changes ?? [], p_href: r?.href, p_label: r?.label });
  if (error) throw new Error(error.message);
}
const report = (id: string, state: AiActionState, r?: ActionResult) =>
  decide(id, state, r).catch(e => console.error('[aiActivity] outcome not recorded', e));

/** Runs a confirmed action. The click is recorded first, and nothing runs if that fails, so no change goes unlogged. */
export async function withActivity<T extends ActionResult>(id: string, run: () => Promise<T>): Promise<T> {
  await decide(id, 'confirmed');
  let out: T;
  try {
    out = await run();
  } catch (e) {
    await report(id, 'failed');
    throw e;
  }
  await report(id, 'done', out);
  return out;
}

export const cancelActivity = (id: string) => report(id, 'cancelled');
