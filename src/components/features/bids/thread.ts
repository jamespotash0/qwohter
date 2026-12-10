/** One thread from two logs: price messages, and wording requests with what came of them. */

import type { BidMessage, WordingEntry } from '@/services/bidsService';
import { ENGINE_TIMEOUT_MS } from './documentState';

export type ThreadItem = { id: string; at: number; variationId: string | null } & (
  | { kind: 'message'; message: BidMessage }
  | { kind: 'wording'; prompt: string; result: string; entry: WordingEntry });

function resultOf(w: WordingEntry, now: number): string {
  if (w.failed) return "Sorry, I couldn't make that change, so your proposal is just as it was. Try saying it another way?";
  if (w.reply) return w.reply;
  if (w.changed) return 'Done, your proposal is updated.';
  // The request is logged before the writer starts, so a young one with no outcome is still running.
  return now - Date.parse(w.created_at) < ENGINE_TIMEOUT_MS ? 'Working on it…' : "I didn't find anything to change there. Point me to the part you mean?";
}

export function buildThread(messages: BidMessage[], wording: WordingEntry[], now = Date.now()): ThreadItem[] {
  return [
    ...messages.map(m => ({ kind: 'message' as const, id: m.id, at: Date.parse(m.created_at), variationId: m.variation_id, message: m })),
    ...wording.map(w => ({ kind: 'wording' as const, id: w.id, at: Date.parse(w.created_at), variationId: w.variationId, prompt: w.prompt, result: resultOf(w, now), entry: w })),
  ].sort((a, b) => a.at - b.at);
}
