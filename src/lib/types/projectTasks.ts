/**
 * Project Tasks Types
 *
 * Type definitions for project task management system
 */

// Same codes as task_board_columns.slug, so tasks land in a board column.
export type TaskStatus = 'todo' | 'in_progress' | 'done';

export type TaskPriority = 'Low' | 'Medium' | 'High';

export interface ProjectTask {
  id: string;
  project_id: string | null; // Nullable for standalone tasks
  proposal_id: string | null; // Optional link to a proposal
  organization_id: string;
  created_by: string;
  assigned_to: string | null; // First of assignee_ids, kept in sync by a trigger
  assignee_ids: string[];
  title: string;
  description: string | null;
  status: string; // Dynamic status from task_board_columns
  priority: TaskPriority | null; // null: no priority set
  due_date: string | null;
  reference: string | null; // Auto-generated reference (e.g., CW-1, TES-2)
  position: number; // Position within column for drag/drop ordering
  created_at: string;
  updated_at: string;
  // Joined data
  creator?: {
    id: string;
    full_name: string;
    email: string;
  };
  assignee?: {
    id: string;
    full_name: string;
    email: string;
  } | null;
  // Project info (for task board - only when fetching org tasks)
  project?: {
    id: string;
    proposal_id?: string;
    proposal?: {
      project_name?: string;
      proposal_number?: string;
    };
  } | null;
}

export interface CreateProjectTaskInput {
  project_id?: string | null; // Optional for standalone tasks
  title: string;
  description?: string;
  status?: string; // Dynamic status from task_board_columns
  priority?: TaskPriority | null;
  assigned_to?: string;
  assignee_ids?: string[];
  due_date?: string;
}

export interface UpdateProjectTaskInput {
  title?: string;
  description?: string;
  status?: string;
  priority?: TaskPriority | null;
  assigned_to?: string | null;
  assignee_ids?: string[];
  due_date?: string | null;
  position?: number;
}

export interface ReorderTasksInput {
  taskId: string;
  newStatus: string;
  newPosition: number;
}

// Fallback names when the org's board columns aren't loaded.
export const TASK_STATUS_LABELS: Record<string, string> = {
  todo: 'To-Do',
  in_progress: 'In Progress',
  done: 'Completed',
  pending: 'Pending',
};

export const taskStatusLabel = (slug: string, columns: { slug: string; name: string }[] = []) =>
  columns.find((c) => c.slug === slug)?.name ?? TASK_STATUS_LABELS[slug] ?? slug;

export const isTaskDone = (status: string) => status === 'done';

export const toggledTaskStatus = (status: string) => (isTaskDone(status) ? 'todo' : 'done');

export const TASK_STATUS_COLORS: Record<string, string> = {
  todo: 'bg-gray-100 text-gray-700 border-gray-200',
  in_progress: 'bg-blue-100 text-blue-700 border-blue-200',
  done: 'bg-green-100 text-green-700 border-green-200',
};

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  'Low': 'Low',
  'Medium': 'Medium',
  'High': 'High',
};

export const TASK_PRIORITY_COLORS: Record<TaskPriority, string> = {
  'Low': 'bg-gray-100 text-gray-600',
  'Medium': 'bg-yellow-100 text-yellow-700',
  'High': 'bg-red-100 text-red-700',
};
