/** Dashboard assistant: one turn from the `ask` function, and the browser-side runners for confirmed actions. */

import { supabase } from '@/integrations/supabase/client';
import type { AskTurn, ProposedAction } from '@shared/ask/run.ts';
import { createBid, functionError, setBidStatus } from '@/services/bidsService';
import { createProjectTask } from '@/services/projectTasksService';
import { parseAction } from '@/lib/askActions';

export type { AskTurn, ProposedAction };
export type AskMessage = { role: 'user' | 'assistant'; content: string };
export interface ActionOutcome { message: string; label: string; href: string }

export async function ask(history: AskMessage[], message: string): Promise<AskTurn> {
  const { data, error } = await supabase.functions.invoke('ask', { body: { history, message } });
  if (error) throw new Error(await functionError(error));
  return data as AskTurn;
}

export function bidChatHref(params: Record<string, unknown>): string {
  const a = parseAction('open_bid_chat', params) as Extract<ReturnType<typeof parseAction>, { type: 'open_bid_chat' }>;
  return `/bids/${a.bid_id}?ask=${encodeURIComponent(a.instruction)}`;
}

/** Runs a confirmed action. draft_email and open_bid_chat are handled by the card (copy, mail, navigate). */
export async function runAction(action: ProposedAction, orgId: string): Promise<ActionOutcome> {
  const a = parseAction(action.type, action.params);
  switch (a.type) {
    case 'create_bid': {
      const bid = await createBid(orgId, a.name, { name: a.customer_name, email: a.customer_email, company: a.company });
      return { message: [`Created ${bid.proposal_number}.`, bid.customerNote].filter(Boolean).join(' '), label: 'Open the proposal', href: `/bids/${bid.id}` };
    }
    case 'create_task': {
      const task = await createProjectTask(orgId, { title: a.title, due_date: a.due, project_id: a.project_id });
      return { message: `Created task ${task.reference ?? task.title}.`, label: 'Open tasks', href: '/task-board' };
    }
    case 'set_bid_status':
      await setBidStatus(a.bid_id, a.status === 'won' ? 'Won' : 'Rejected');
      return { message: `Marked ${a.status}.`, label: 'Open the proposal', href: `/bids/${a.bid_id}` };
    default:
      throw new Error(`"${action.type}" is not run from here.`);
  }
}

/** The records an action points at, by name. null = the id was given but nothing visible matches it. */
export interface ActionRecords { proposal?: string | null; project?: string | null }

export async function resolveActionRecords(params: Record<string, unknown>): Promise<ActionRecords> {
  const out: ActionRecords = {};
  const bidId = typeof params.bid_id === 'string' && params.bid_id ? params.bid_id : null;
  const projectId = typeof params.project_id === 'string' && params.project_id ? params.project_id : null;
  const [bid, project] = await Promise.all([
    bidId ? supabase.from('proposals').select('proposal_number, project_name').eq('id', bidId).maybeSingle() : null,
    projectId ? supabase.from('projects').select('id, proposals(project_name, proposal_number)').eq('id', projectId).maybeSingle() : null,
  ]);
  if (bid) out.proposal = bid.data ? `${bid.data.proposal_number} ${bid.data.project_name ?? ''}`.trim() : null;
  if (project) {
    const p = project.data?.proposals as { project_name: string | null; proposal_number: string | null } | null | undefined;
    out.project = project.data ? (p?.project_name ?? p?.proposal_number ?? 'Untitled project') : null;
  }
  return out;
}
