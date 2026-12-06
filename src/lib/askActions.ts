/** Checks the params the assistant filled for an action before anything runs. The model's output is untrusted. */

import { format, isValid, parseISO } from 'date-fns';
import { isValidEmail } from '@/lib/utils/contactUtils';
import type { TaskPriority, TaskStatus } from '@/lib/types/projectTasks';

export type ParsedAction =
  | { type: 'create_bid'; name: string; customer_name?: string; customer_email?: string; company?: string }
  | { type: 'create_task'; title: string; due?: string; project_id?: string }
  | { type: 'update_task'; task_id: string; status?: TaskStatus; title?: string; due?: string; priority?: TaskPriority }
  | { type: 'set_reminder'; title: string; remind_at: string; task_id?: string; project_id?: string }
  | { type: 'add_contact'; name: string; email?: string; phone?: string; company?: string }
  | { type: 'edit_bid'; bid_id: string; name?: string; due?: string; job_location?: string; customer_name?: string; customer_email?: string; company?: string }
  | { type: 'set_bid_status'; bid_id: string; status: 'won' | 'lost' }
  | { type: 'open_bid_chat'; bid_id: string; instruction: string }
  | { type: 'draft_email'; to: string; subject: string; body: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The UI calls bids proposals.
const label = (key: string) => (key === 'bid_id' ? 'proposal' : key.replace(/_id$/, '').replace(/_/g, ' '));

function text(p: Record<string, unknown>, key: string): string {
  const v = p[key];
  if (typeof v !== 'string' || !v.trim()) throw new Error(`The assistant left out ${label(key)}.`);
  return v.trim();
}
const optional = (p: Record<string, unknown>, key: string) =>
  typeof p[key] === 'string' && p[key].trim() ? p[key].trim() : undefined;
function id(value: string | undefined, key: string) {
  if (value !== undefined && !UUID.test(value)) throw new Error(`The ${label(key)} the assistant gave is not a valid record.`);
  return value;
}

function oneOf<T extends string>(p: Record<string, unknown>, key: string, allowed: readonly T[]): T | undefined {
  const v = optional(p, key);
  if (v !== undefined && !allowed.includes(v as T)) throw new Error(`"${v}" is not a ${label(key)} I can set.`);
  return v as T | undefined;
}
function day(p: Record<string, unknown>, key: string) {
  const v = optional(p, key);
  if (v !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !isValid(parseISO(v)))) throw new Error(`"${v}" is not a date.`);
  return v;
}
function email(p: Record<string, unknown>, key: string) {
  const v = optional(p, key);
  if (v !== undefined && !isValidEmail(v)) throw new Error(`"${v}" is not an email address.`);
  return v;
}
const anyOf = (a: object) => {
  if (!Object.values(a).some(v => v !== undefined)) throw new Error('The assistant left out what to change.');
};

/** '2026-12-04' -> 'Dec 4, 2026'; '2026-12-04T09:00' -> 'Dec 4, 2026, 9:00 AM'. Anything else as is. */
export function showDate(v: string): string {
  const d = parseISO(v);
  return isValid(d) ? format(d, v.includes('T') ? 'MMM d, yyyy, h:mm a' : 'MMM d, yyyy') : v;
}

/** "Due date: Dec 8, 2026 → Dec 12, 2026" for each field that really changed; the activity log's format. */
export const changeLines = (fields: [label: string, from: string | null | undefined, to: string | null | undefined][]): string[] =>
  fields.filter(([, from, to]) => to !== undefined && (from ?? '') !== (to ?? '')).map(([l, from, to]) => `${l}: ${from?.trim() ? from : 'none'} → ${to?.trim() ? to : 'none'}`);

/** Lines taken out and put in, for long text like the proposal rules. */
export function textChanges(from: string, to: string): string[] {
  const lines = (s: string) => s.split('\n').map(l => l.trim()).filter(Boolean);
  const [a, b] = [lines(from), lines(to)];
  const all = [...a.filter(l => !b.includes(l)).map(l => `Removed: ${l}`), ...b.filter(l => !a.includes(l)).map(l => `Added: ${l}`)];
  return all.length > 40 ? [...all.slice(0, 40), `and ${all.length - 40} more lines`] : all;
}

const MAX_HISTORY = 4000; // the ask function drops longer turns

/** An assistant turn as the model should remember it: its text plus what became of each card, so it doesn't offer one twice. */
export function withCardNotes(content: string, cards: { summary: string; outcome: string }[] | undefined): string {
  if (!cards?.length) return content;
  const notes = `\n\n<cards>\n${cards.map(c => `${c.summary}: ${c.outcome}`).join('\n')}\n</cards>`.slice(0, MAX_HISTORY / 2);
  return content.slice(0, MAX_HISTORY - notes.length) + notes;
}

export function parseAction(type: string, params: Record<string, unknown> | null | undefined): ParsedAction {
  const p = params ?? {};
  switch (type) {
    case 'create_bid':
      return {
        type, name: text(p, 'name'),
        customer_name: optional(p, 'customer_name'), customer_email: optional(p, 'customer_email'), company: optional(p, 'company'),
      };
    case 'create_task':
      return { type, title: text(p, 'title'), due: optional(p, 'due'), project_id: id(optional(p, 'project_id'), 'project_id') };
    case 'update_task': {
      const changes = {
        status: oneOf(p, 'status', ['todo', 'in_progress', 'done'] as const), title: optional(p, 'title'),
        due: day(p, 'due'), priority: oneOf(p, 'priority', ['Low', 'Medium', 'High'] as const),
      };
      anyOf(changes);
      return { type, task_id: id(text(p, 'task_id'), 'task_id')!, ...changes };
    }
    case 'set_reminder': {
      const remind_at = text(p, 'remind_at');
      // No offset: it is read in this browser's time zone, the one the assistant was told.
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(remind_at) || !isValid(parseISO(remind_at))) throw new Error(`"${remind_at}" is not a date and time.`);
      if (parseISO(remind_at) <= new Date()) throw new Error('That reminder time has already passed.');
      return { type, title: text(p, 'title'), remind_at, task_id: id(optional(p, 'task_id'), 'task_id'), project_id: id(optional(p, 'project_id'), 'project_id') };
    }
    case 'add_contact':
      return { type, name: text(p, 'name'), email: email(p, 'email'), phone: optional(p, 'phone'), company: optional(p, 'company') };
    case 'edit_bid': {
      const changes = {
        name: optional(p, 'name'), due: day(p, 'due'), job_location: optional(p, 'job_location'),
        customer_name: optional(p, 'customer_name'), customer_email: email(p, 'customer_email'), company: optional(p, 'company'),
      };
      anyOf(changes);
      return { type, bid_id: id(text(p, 'bid_id'), 'bid_id')!, ...changes };
    }
    case 'set_bid_status': {
      const bid_id = id(text(p, 'bid_id'), 'bid_id')!;
      const status = text(p, 'status');
      if (status !== 'won' && status !== 'lost') throw new Error(`"${status}" is not won or lost.`);
      return { type, bid_id, status };
    }
    case 'open_bid_chat':
      return { type, bid_id: id(text(p, 'bid_id'), 'bid_id')!, instruction: text(p, 'instruction') };
    case 'draft_email':
      return { type, to: text(p, 'to'), subject: text(p, 'subject'), body: text(p, 'body') };
    default:
      throw new Error(`I don't know how to run "${type}".`);
  }
}
