// Which tasks the board shows: person, priority, due date, job and a text search, all combined.
import { differenceInCalendarDays } from 'date-fns';
import { parseLocalDate } from '@/lib/utils';
import type { ProjectTask, TaskPriority } from '@/lib/types/projectTasks';

export type DueFilter = 'any' | 'overdue' | 'today' | 'week' | 'none';

export interface TaskFilters {
  search: string;
  /** 'all' or a user id: tasks that person is assigned to. */
  person: string;
  /** Empty means any; 'none' matches tasks with no priority. */
  priorities: (TaskPriority | 'none')[];
  due: DueFilter;
  /** 'any', 'none' (no job), or a project id. */
  job: string;
}

export const NO_FILTERS: Omit<TaskFilters, 'person'> = { search: '', priorities: [], due: 'any', job: 'any' };

export const DUE_LABEL: Record<DueFilter, string> = {
  any: 'Any due date',
  overdue: 'Overdue',
  today: 'Due today',
  week: 'Due in the next 7 days',
  none: 'No due date',
};

function dueMatches(due: string | null, filter: DueFilter, today: Date) {
  if (filter === 'any') return true;
  if (filter === 'none') return !due;
  if (!due) return false;
  const days = differenceInCalendarDays(parseLocalDate(due), today);
  if (filter === 'overdue') return days < 0;
  if (filter === 'today') return days === 0;
  return days >= 0 && days <= 7;
}

export function matchesFilters(task: ProjectTask, f: TaskFilters, today = new Date()): boolean {
  if (f.person !== 'all' && !(task.assignee_ids ?? []).includes(f.person)) return false;
  if (f.priorities.length && !f.priorities.includes(task.priority ?? 'none')) return false;
  if (!dueMatches(task.due_date, f.due, today)) return false;
  if (f.job === 'none' && task.project_id) return false;
  if (f.job !== 'any' && f.job !== 'none' && task.project_id !== f.job) return false;
  const q = f.search.trim().toLowerCase();
  if (!q) return true;
  return [task.title, task.reference, task.description, task.project?.proposal?.project_name]
    .some((v) => v?.toLowerCase().includes(q));
}

/** Filters beyond the person picker, for the "Clear filters" button. */
export const activeFilterCount = (f: TaskFilters) =>
  Number(!!f.search.trim()) + Number(f.priorities.length > 0) + Number(f.due !== 'any') + Number(f.job !== 'any');
