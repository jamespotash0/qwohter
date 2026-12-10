/** Dashboard assistant: one turn from the `ask` function, and the browser-side runners for confirmed actions. */

import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { supabase } from '@/integrations/supabase/client';
import type { AskTurn, ProposedAction } from '@shared/ask/run.ts';
import { createBid, editDraftBid, findOrCreateCustomer, functionError, setBidStatus } from '@/services/bidsService';
import { createProjectTask, deleteProjectTask, fetchProjectTaskById, updateProjectTask } from '@/services/projectTasksService';
import { scheduleTaskReminder } from '@/services/scheduledNotificationsService';
import { withActivity, type ActionResult } from '@/services/aiActivityService';
import { changeLines, parseAction, showDate } from '@/lib/askActions';
import { taskStatusLabel, type ProjectTask } from '@/lib/types/projectTasks';

export type { AskTurn, ProposedAction };
export type AskMessage = { role: 'user' | 'assistant'; content: string };
/** message and linkText are for the card; changes, href and label go to the activity log. */
export interface ActionOutcome extends ActionResult { message: string; linkText: string; href: string; label: string }

export async function ask(history: AskMessage[], message: string): Promise<AskTurn> {
  const { data, error } = await supabase.functions.invoke('ask', { body: { history, message, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } });
  if (error) throw new Error(await functionError(error));
  return data as AskTurn;
}

export function bidChatHref(params: Record<string, unknown>): string {
  const a = parseAction('open_bid_chat', params) as Extract<ReturnType<typeof parseAction>, { type: 'open_bid_chat' }>;
  return `/bids/${a.bid_id}?ask=${encodeURIComponent(a.instruction)}`;
}

const taskName = (t: ProjectTask) => [t.reference, t.title].filter(Boolean).join(' ');
const taskHref = (t: ProjectTask) => `/task-board?task=${encodeURIComponent(t.reference ?? t.id)}`;

async function setReminder(a: Extract<ReturnType<typeof parseAction>, { type: 'set_reminder' }>, orgId: string): Promise<ActionOutcome> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Sign in again to set a reminder.');
  // Reminders hang off a task, so one on its own gets a task due that day.
  const task = a.task_id
    ? await fetchProjectTaskById(a.task_id)
    : await createProjectTask(orgId, { title: a.title, due_date: a.remind_at.slice(0, 10), project_id: a.project_id });
  try {
    await scheduleTaskReminder({
      taskId: task.id, userId: user.id, organizationId: orgId, scheduledFor: new Date(a.remind_at).toISOString(),
      dueDate: task.due_date, taskTitle: task.title, taskReference: task.reference, priority: task.priority ?? undefined, proposalId: task.proposal_id,
    });
  } catch (e) {
    // Otherwise trying again would make a second task.
    if (!a.task_id) await deleteProjectTask(task.id).catch(() => {});
    throw e;
  }
  const when = showDate(a.remind_at);
  return {
    message: `I'll remind you ${when}.`, linkText: 'Open the task', href: taskHref(task), label: taskName(task),
    changes: [...(a.task_id ? [] : [`Task created: ${task.title}`]), `Reminder set for ${when}`],
  };
}

async function addContact(a: Extract<ReturnType<typeof parseAction>, { type: 'add_contact' }>, orgId: string): Promise<ActionOutcome> {
  const before = await supabase.from('contacts').select('id, emails, phones, company_name').eq('organization_id', orgId);
  if (before.error) throw before.error;
  // The same matching as proposals use: an email or name already on file is reused, not doubled.
  const { refs, note } = await findOrCreateCustomer(orgId, { name: a.name, email: a.email, company: a.company });
  if (!refs.contact_id) throw new Error('The contact was not saved.');
  const old = before.data.find(c => c.id === refs.contact_id);
  const phones = (old?.phones ?? []) as unknown[];
  const addPhone = !!a.phone && !phones.length;
  if (addPhone) {
    const { error } = await supabase.from('contacts').update({ phones: [{ number: parsePhoneNumberFromString(a.phone!, 'US')?.number ?? a.phone!, type: 'Mobile' }] }).eq('id', refs.contact_id);
    if (error) throw error;
  }
  const now = await supabase.from('contacts').select('full_name, emails, company_name').eq('id', refs.contact_id).single();
  if (now.error) throw now.error;
  const changes = [
    ...(old ? [] : [`Contact created: ${now.data.full_name}`]),
    ...changeLines([
      ['Email', old?.emails.join(', '), now.data.emails.join(', ')],
      ['Company', old?.company_name, now.data.company_name],
      ['Phone', '', addPhone ? a.phone : ''],
    ]),
  ];
  const message = !old ? `Added ${now.data.full_name}.` : changes.length ? `${now.data.full_name} was already in Contacts; I filled in what was missing.` : `${now.data.full_name} is already in Contacts.`;
  return { message: [message, note].filter(Boolean).join(' '), linkText: 'Open contacts', href: '/contacts', label: now.data.full_name, changes };
}

async function run(action: ProposedAction, orgId: string): Promise<ActionOutcome> {
  const a = parseAction(action.type, action.params);
  switch (a.type) {
    case 'create_bid': {
      const bid = await createBid(orgId, a.name, { name: a.customer_name, email: a.customer_email, company: a.company });
      const label = `${bid.proposal_number} ${a.name}`;
      return { message: [`Created ${bid.proposal_number}.`, bid.customerNote].filter(Boolean).join(' '), linkText: 'Open the proposal', href: `/bids/${bid.id}`, label, changes: [`Proposal created: ${label}`] };
    }
    case 'create_task': {
      const task = await createProjectTask(orgId, { title: a.title, due_date: a.due, project_id: a.project_id });
      return { message: `Created task ${task.reference ?? task.title}.`, linkText: 'Open the task', href: taskHref(task), label: taskName(task),
        changes: [`Task created: ${task.title}`, ...changeLines([['Due date', null, a.due && showDate(a.due)]])] };
    }
    case 'update_task': {
      const old = await fetchProjectTaskById(a.task_id);
      const task = await updateProjectTask(a.task_id, {
        ...(a.status && { status: a.status }), ...(a.title && { title: a.title }), ...(a.due && { due_date: a.due }), ...(a.priority && { priority: a.priority }),
      });
      const changes = changeLines([
        ['Status', taskStatusLabel(old.status), taskStatusLabel(task.status)], ['Title', old.title, task.title],
        ['Due date', old.due_date && showDate(old.due_date), task.due_date && showDate(task.due_date)], ['Priority', old.priority, task.priority],
      ]);
      return { message: changes.length ? `Updated ${task.reference ?? task.title}.` : 'It was already set that way.', linkText: 'Open the task', href: taskHref(task), label: taskName(task), changes };
    }
    case 'set_reminder':
      return setReminder(a, orgId);
    case 'add_contact':
      return addContact(a, orgId);
    case 'edit_bid': {
      const { before, after, note } = await editDraftBid(orgId, a.bid_id, {
        project_name: a.name, due_date: a.due, job_location: a.job_location, customer: { name: a.customer_name, email: a.customer_email, company: a.company },
      });
      const changes = changeLines([
        ['Name', before.project_name, after.project_name], ['Due date', before.due_date && showDate(before.due_date), after.due_date && showDate(after.due_date)],
        ['Job site', before.job_location, after.job_location], ['Customer', before.client_name, after.client_name], ['Company', before.client_company, after.client_company],
      ]);
      const label = `${after.proposal_number} ${after.project_name ?? ''}`.trim();
      return { message: [changes.length ? `Updated ${after.proposal_number}.` : 'It was already set that way.', note].filter(Boolean).join(' '), linkText: 'Open the proposal', href: `/bids/${a.bid_id}`, label, changes };
    }
    case 'set_bid_status': {
      const { data: old } = await supabase.from('proposals').select('status, proposal_number, project_name').eq('id', a.bid_id).maybeSingle();
      const status = a.status === 'won' ? 'Won' : 'Rejected';
      await setBidStatus(a.bid_id, status);
      return { message: `Marked ${a.status}.`, linkText: 'Open the proposal', href: `/bids/${a.bid_id}`,
        label: [old?.proposal_number, old?.project_name].filter(Boolean).join(' '), changes: changeLines([['Status', old?.status, status]]) };
    }
    default:
      throw new Error(`"${action.type}" is not run from here.`);
  }
}

/** Runs a confirmed action and logs it. draft_email and open_bid_chat are handled by the card (copy, mail, navigate). */
export const runAction = (action: ProposedAction, orgId: string): Promise<ActionOutcome> => withActivity(action.id, () => run(action, orgId));

/** The records an action points at, by name. null = the id was given but nothing visible matches it. */
export interface ActionRecords { proposal?: string | null; project?: string | null; task?: string | null }

export async function resolveActionRecords(params: Record<string, unknown>): Promise<ActionRecords> {
  const out: ActionRecords = {};
  const bidId = typeof params.bid_id === 'string' && params.bid_id ? params.bid_id : null;
  const projectId = typeof params.project_id === 'string' && params.project_id ? params.project_id : null;
  const taskId = typeof params.task_id === 'string' && params.task_id ? params.task_id : null;
  const [bid, project, task] = await Promise.all([
    bidId ? supabase.from('proposals').select('proposal_number, project_name').eq('id', bidId).maybeSingle() : null,
    projectId ? supabase.from('projects').select('id, proposals(project_name, proposal_number)').eq('id', projectId).maybeSingle() : null,
    taskId ? supabase.from('project_tasks').select('reference, title').eq('id', taskId).maybeSingle() : null,
  ]);
  if (task) out.task = task.data ? [task.data.reference, task.data.title].filter(Boolean).join(' ') : null;
  if (bid) out.proposal = bid.data ? `${bid.data.proposal_number} ${bid.data.project_name ?? ''}`.trim() : null;
  if (project) {
    const p = project.data?.proposals as { project_name: string | null; proposal_number: string | null } | null | undefined;
    out.project = project.data ? (p?.project_name ?? p?.proposal_number ?? 'Untitled project') : null;
  }
  return out;
}
