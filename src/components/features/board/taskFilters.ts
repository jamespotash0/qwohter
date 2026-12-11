// Which tasks the board shows: person, priority, due date, project and a text search, all combined.
import { differenceInCalendarDays } from 'date-fns';
import { parseLocalDate } from '@/lib/utils';
import type { ProjectTask, TaskPriority } from '@/lib/types/projectTasks';

export type DueFilter = 'overdue' | 'today' | 'week' | 'none';

// Each list is "any of these"; an empty list doesn't filter.
export interface TaskFilters {
  search: string;
  /** User ids: tasks assigned to any of them. */
  people: string[];
  /** 'none' matches tasks with no priority. */
  priorities: (TaskPriority | 'none')[];
  due: DueFilter[];
  /** Project ids, or 'none' for tasks not linked to a project. */
  projects: string[];
}

export const NO_FILTERS: TaskFilters = { search: '', people: [], priorities: [], due: [], projects: [] };

export const DUE_LABEL: Record<DueFilter, string> = {
  overdue: 'Overdue',
  today: 'Due today',
  week: 'Due in the next 7 days',
  none: 'No due date',
};

function dueMatches(due: string | null, filter: DueFilter, today: Date) {
  if (filter === 'none') return !due;
  if (!due) return false;
  const days = differenceInCalendarDays(parseLocalDate(due), today);
  if (filter === 'overdue') return days < 0;
  if (filter === 'today') return days === 0;
  return days >= 0 && days <= 7;
}

/** The project board's filters: priority, due (completion) date and search; projects have no people or project link. */
export function matchesProjectFilters(
  p: { priority: string | null; completion_date: string | null; proposal?: { project_name?: string | null; proposal_number?: string | null; client_name?: string | null; client_company?: string | null } | null },
  f: TaskFilters, today = new Date(),
): boolean {
  if (f.priorities.length && !f.priorities.includes((p.priority as TaskPriority | null) ?? 'none')) return false;
  if (f.due.length && !f.due.some((d) => dueMatches(p.completion_date, d, today))) return false;
  const q = f.search.trim().toLowerCase();
  if (!q) return true;
  const r = p.proposal;
  return [r?.project_name, r?.proposal_number, r?.client_name, r?.client_company].some((v) => v?.toLowerCase().includes(q));
}

export function matchesFilters(task: ProjectTask, f: TaskFilters, today = new Date()): boolean {
  if (f.people.length && !f.people.some((id) => (task.assignee_ids ?? []).includes(id))) return false;
  if (f.priorities.length && !f.priorities.includes(task.priority ?? 'none')) return false;
  if (f.due.length && !f.due.some((d) => dueMatches(task.due_date, d, today))) return false;
  if (f.projects.length && !f.projects.includes(task.project_id ?? 'none')) return false;
  const q = f.search.trim().toLowerCase();
  if (!q) return true;
  return [task.title, task.reference, task.description, task.project?.proposal?.project_name]
    .some((v) => v?.toLowerCase().includes(q));
}

