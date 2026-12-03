/** Dashboard assistant: one turn from the `ask` function, and the browser-side runners for confirmed actions. */

import { supabase } from '@/integrations/supabase/client';
import type { AskTurn, ProposedAction } from '@shared/ask/run.ts';
import { createBid, functionError, setBidStatus } from '@/services/bidsService';
import { createProjectTask } from '@/services/projectTasksService';

export type { AskTurn, ProposedAction };
export type AskMessage = { role: 'user' | 'assistant'; content: string };
export interface ActionOutcome { message: string; label: string; href: string }

export async function ask(history: AskMessage[], message: string): Promise<AskTurn> {
  const { data, error } = await supabase.functions.invoke('ask', { body: { history, message } });
  if (error) throw new Error(await functionError(error));
  return data as AskTurn;
}

// The model fills params; treat them as untrusted input.
function text(params: Record<string, unknown>, key: string): string {
  const v = params[key];
  if (typeof v !== 'string' || !v.trim()) throw new Error(`The assistant left out ${key.replace(/_/g, ' ')}.`);
  return v.trim();
}
const optional = (params: Record<string, unknown>, key: string) =>
  typeof params[key] === 'string' && (params[key] as string).trim() ? (params[key] as string).trim() : undefined;

export const bidChatHref = (params: Record<string, unknown>) =>
  `/bids/${encodeURIComponent(text(params, 'bid_id'))}?ask=${encodeURIComponent(text(params, 'instruction'))}`;

/** Runs a confirmed action. draft_email and open_bid_chat are handled by the card (copy, mail, navigate). */
export async function runAction(action: ProposedAction, orgId: string): Promise<ActionOutcome> {
  const p = action.params ?? {};
  switch (action.type) {
    case 'create_bid': {
      const bid = await createBid(orgId, text(p, 'name'));
      return { message: `Created ${bid.bid_number}.`, label: 'Open the proposal', href: `/bids/${bid.id}` };
    }
    case 'create_task': {
      const task = await createProjectTask(orgId, {
        title: text(p, 'title'),
        due_date: optional(p, 'due'),
        project_id: optional(p, 'project_id'),
      });
      return { message: `Created task ${task.reference ?? task.title}.`, label: 'Open tasks', href: '/task-board' };
    }
    case 'set_bid_status': {
      const status = text(p, 'status');
      if (status !== 'won' && status !== 'lost') throw new Error(`"${status}" is not won or lost.`);
      const id = text(p, 'bid_id');
      await setBidStatus(id, status);
      return { message: `Marked ${status}.`, label: 'Open the proposal', href: `/bids/${id}` };
    }
    default:
      throw new Error(`I don't know how to run "${action.type}".`);
  }
}
