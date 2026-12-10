/**
 * Project Tasks Service
 *
 * Service for managing project tasks
 */

import { supabase } from '@/integrations/supabase/client';
import type {
  ProjectTask,
  CreateProjectTaskInput,
  UpdateProjectTaskInput,
} from '@/lib/types/projectTasks';
import { logTaskActivity } from './taskCommentsService';

// =============================================================================
// Task Reference Generation (app-side with retry)
// =============================================================================

/**
 * Get the next task reference number for an organization
 */
async function getNextTaskReference(organizationId: string): Promise<string> {
  // Stored prefix, not the name: a rename must not change references or restart numbering.
  const { data: org } = await supabase
    .from('organizations')
    .select('org_prefix')
    .eq('id', organizationId)
    .single();

  const initials = (org as { org_prefix: string } | null)?.org_prefix || 'TSK';

  // Find max existing reference number
  const { data: tasks } = await supabase
    .from('project_tasks')
    .select('reference')
    .eq('organization_id', organizationId)
    .not('reference', 'is', null);

  let maxNum = 0;
  const pattern = new RegExp(`^${initials}-(\\d+)$`);

  const taskList = (tasks || []) as { reference: string | null }[];
  for (const task of taskList) {
    if (!task.reference) continue;
    const match = task.reference.match(pattern);
    if (match && match[1]) {
      const num = parseInt(match[1], 10);
      if (num > maxNum) maxNum = num;
    }
  }

  return `${initials}-${maxNum + 1}`;
}

const MAX_RETRY_ATTEMPTS = 3;

export async function fetchProjectTasks(projectId: string): Promise<ProjectTask[]> {
  const { data, error } = await supabase
    .from('project_tasks')
    .select(`
      *,
      creator:profiles!project_tasks_created_by_fkey (
        id,
        full_name,
        email
      ),
      assignee:profiles!project_tasks_assigned_to_fkey (
        id,
        full_name,
        email
      )
    `)
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data || []) as unknown as ProjectTask[];
}

/**
 * Fetch all tasks for an organization (for Task Board)
 * Includes project info for linked tasks
 */
export async function fetchOrganizationTasks(organizationId: string): Promise<ProjectTask[]> {
  const { data, error } = await supabase
    .from('project_tasks')
    .select(`
      *,
      creator:profiles!project_tasks_created_by_fkey (
        id,
        full_name,
        email
      ),
      assignee:profiles!project_tasks_assigned_to_fkey (
        id,
        full_name,
        email
      ),
      project:projects (
        id,
        proposal_id,
        proposal:proposals (
          project_name,
          proposal_number
        )
      )
    `)
    .eq('organization_id', organizationId)
    .order('position', { ascending: true });

  if (error) throw error;
  return (data || []) as unknown as ProjectTask[];
}

export async function fetchProjectTaskById(taskId: string): Promise<ProjectTask> {
  const { data, error } = await supabase
    .from('project_tasks')
    .select(`
      *,
      creator:profiles!project_tasks_created_by_fkey (
        id,
        full_name,
        email
      ),
      assignee:profiles!project_tasks_assigned_to_fkey (
        id,
        full_name,
        email
      )
    `)
    .eq('id', taskId)
    .single();

  if (error) throw error;
  return data as unknown as ProjectTask;
}

export async function createProjectTask(
  organizationId: string,
  input: CreateProjectTaskInput
): Promise<ProjectTask> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');

  // Retry loop for handling reference conflicts (race condition)
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt++) {
    // Generate reference app-side (allows retry on conflict)
    const reference = await getNextTaskReference(organizationId);

    // Build insert object
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const insertData: any = {
      organization_id: organizationId,
      created_by: user.id,
      reference, // App-generated reference
      title: input.title,
      description: input.description || null,
      status: input.status || 'todo',
      priority: input.priority === undefined ? 'Medium' : input.priority, // null means no priority
      due_date: input.due_date || null,
      // Default to the creator when nobody is picked.
      assignee_ids: input.assignee_ids?.length ? input.assignee_ids : [input.assigned_to ?? user.id],
    };

    // Only include project_id if it's truthy (not null/undefined)
    if (input.project_id) {
      insertData.project_id = input.project_id;
    }

    const { data, error } = await supabase
      .from('project_tasks')
      .insert(insertData)
      .select(`
        *,
        creator:profiles!project_tasks_created_by_fkey (
          id,
          full_name,
          email
        ),
        assignee:profiles!project_tasks_assigned_to_fkey (
          id,
          full_name,
          email
        )
      `)
      .single();

    if (!error) {
      const task = data as unknown as ProjectTask;

      // Log task creation activity (fire-and-forget)
      logTaskActivity(task.id, organizationId, 'created', {
        title: task.title,
        status: task.status,
        priority: task.priority,
      }).catch(() => {}); // Silent fail - don't block task creation

      return task;
    }

    // Check if it's a duplicate reference error (code 23505)
    if (error.code === '23505' && error.message.includes('reference')) {
      lastError = new Error(`Duplicate reference conflict: ${error.message}`);
      // Small delay before retry to reduce collision chance
      await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
      continue;
    }

    // Other error - throw immediately
    throw error;
  }

  // All retries failed
  throw lastError || new Error('Failed to create task after multiple attempts');
}

export async function updateProjectTask(
  taskId: string,
  input: UpdateProjectTaskInput
): Promise<ProjectTask> {
  // First, get the current task values for change detection
  const { data: oldTaskData } = await supabase
    .from('project_tasks')
    .select('organization_id, title, description, status, priority, due_date, assigned_to, assignee_ids')
    .eq('id', taskId)
    .single();

  const oldTask = oldTaskData as {
    organization_id: string;
    title: string;
    description: string | null;
    status: string;
    priority: string | null;
    due_date: string | null;
    assigned_to: string | null;
    assignee_ids: string[];
  } | null;

  // Type assertion needed until migration is applied and types regenerated
  const { data, error } = await (supabase
    .from('project_tasks') as ReturnType<typeof supabase.from>)
    .update({
      ...input,
      updated_at: new Date().toISOString(),
    } as Record<string, unknown>)
    .eq('id', taskId)
    .select(`
      *,
      creator:profiles!project_tasks_created_by_fkey (
        id,
        full_name,
        email
      ),
      assignee:profiles!project_tasks_assigned_to_fkey (
        id,
        full_name,
        email
      )
    `)
    .single();

  if (error) throw error;

  const newTask = data as unknown as ProjectTask;

  // Log activities for changes (fire-and-forget)
  if (oldTask) {
    const orgId = oldTask.organization_id;

    // Status changed
    if (input.status && input.status !== oldTask.status) {
      logTaskActivity(taskId, orgId, 'status_changed', {
        from_status: oldTask.status,
        to_status: input.status,
      }).catch(() => {});
    }

    // Priority changed
    if (input.priority !== undefined && input.priority !== oldTask.priority) {
      logTaskActivity(taskId, orgId, 'priority_changed', {
        from_priority: oldTask.priority || 'none',
        to_priority: input.priority || 'none',
      }).catch(() => {});
    }

    // Due date changed
    if (input.due_date !== undefined && input.due_date !== oldTask.due_date) {
      logTaskActivity(taskId, orgId, 'due_date_changed', {
        from_due_date: oldTask.due_date,
        to_due_date: input.due_date,
      }).catch(() => {});
    }

    // Title changed
    if (input.title && input.title !== oldTask.title) {
      logTaskActivity(taskId, orgId, 'title_updated', {
        from_title: oldTask.title,
        to_title: input.title,
      }).catch(() => {});
    }

    // Description changed
    if (input.description !== undefined && input.description !== oldTask.description) {
      logTaskActivity(taskId, orgId, 'description_updated', {}).catch(() => {});
    }

    // People added or removed
    if (input.assignee_ids) {
      const added = input.assignee_ids.filter(id => !oldTask.assignee_ids?.includes(id));
      if (added.length) {
        supabase.from('profiles').select('full_name, email').in('id', added).then(({ data: people }) =>
          logTaskActivity(taskId, orgId, 'assigned', {
            assigned_to: added[0],
            assigned_to_name: (people || []).map(p => p.full_name || p.email).join(', '),
          })
        ).then(undefined, () => {});
      } else if (input.assignee_ids.length === 0 && oldTask.assignee_ids?.length) {
        logTaskActivity(taskId, orgId, 'unassigned', {}).catch(() => {});
      }
    } else if (input.assigned_to !== undefined && input.assigned_to !== oldTask.assigned_to) {
      if (input.assigned_to) {
        logTaskActivity(taskId, orgId, 'assigned', {
          assigned_to: input.assigned_to,
          assigned_to_name: newTask.assignee?.full_name || newTask.assignee?.email,
        }).catch(() => {});
      } else {
        logTaskActivity(taskId, orgId, 'unassigned', {}).catch(() => {});
      }
    }
  }

  return newTask;
}

export async function deleteProjectTask(taskId: string): Promise<void> {
  const { error } = await supabase
    .from('project_tasks')
    .delete()
    .eq('id', taskId);

  if (error) throw error;
}

export async function assignTask(taskId: string, userId: string | null): Promise<ProjectTask> {
  return updateProjectTask(taskId, { assigned_to: userId });
}

export async function updateTaskStatus(
  taskId: string,
  status: string
): Promise<ProjectTask> {
  return updateProjectTask(taskId, { status });
}

export async function updateTaskPriority(
  taskId: string,
  priority: 'Low' | 'Medium' | 'High'
): Promise<ProjectTask> {
  return updateProjectTask(taskId, { priority });
}

// Type helper for task position queries
interface TaskPositionRow {
  id: string;
  position: number;
  status?: string;
}

/**
 * Reorder a task within or across columns
 * Updates the task's status and position, and shifts other tasks accordingly
 */
export async function reorderTask(
  organizationId: string,
  taskId: string,
  newStatus: string,
  newPosition: number
): Promise<void> {
  // Get the current task to know its old status
  const { data: currentTaskData, error: fetchError } = await supabase
    .from('project_tasks')
    .select('status, position')
    .eq('id', taskId)
    .single();

  if (fetchError) throw fetchError;

  const currentTask = currentTaskData as unknown as { status: string; position: number };
  const oldStatus = currentTask.status;
  const oldPosition = currentTask.position;
  const isSameColumn = oldStatus === newStatus;

  // Helper to shift tasks
  const shiftTasks = async (tasks: TaskPositionRow[], delta: number) => {
    for (const task of tasks) {
      await (supabase
        .from('project_tasks') as ReturnType<typeof supabase.from>)
        .update({ position: task.position + delta } as Record<string, unknown>)
        .eq('id', task.id);
    }
  };

  // 1. If moving to different column, shift tasks in old column up
  if (!isSameColumn) {
    const { data: tasksToShiftData } = await supabase
      .from('project_tasks')
      .select('id, position')
      .eq('organization_id', organizationId)
      .eq('status', oldStatus)
      .gt('position', oldPosition);

    const tasksToShift = (tasksToShiftData || []) as unknown as TaskPositionRow[];
    await shiftTasks(tasksToShift, -1);
  }

  // 2. Shift tasks in target column to make room
  if (isSameColumn) {
    // Moving within same column
    if (newPosition < oldPosition) {
      // Moving up: shift tasks between newPosition and oldPosition down
      const { data: tasksToShiftData } = await supabase
        .from('project_tasks')
        .select('id, position')
        .eq('organization_id', organizationId)
        .eq('status', newStatus)
        .gte('position', newPosition)
        .lt('position', oldPosition);

      const tasksToShift = (tasksToShiftData || []) as unknown as TaskPositionRow[];
      await shiftTasks(tasksToShift, 1);
    } else if (newPosition > oldPosition) {
      // Moving down: shift tasks between oldPosition and newPosition up
      const { data: tasksToShiftData } = await supabase
        .from('project_tasks')
        .select('id, position')
        .eq('organization_id', organizationId)
        .eq('status', newStatus)
        .gt('position', oldPosition)
        .lte('position', newPosition);

      const tasksToShift = (tasksToShiftData || []) as unknown as TaskPositionRow[];
      await shiftTasks(tasksToShift, -1);
    }
  } else {
    // Moving to different column: shift tasks at and after newPosition down
    const { data: tasksToShiftData } = await supabase
      .from('project_tasks')
      .select('id, position')
      .eq('organization_id', organizationId)
      .eq('status', newStatus)
      .gte('position', newPosition);

    const tasksToShift = (tasksToShiftData || []) as unknown as TaskPositionRow[];
    await shiftTasks(tasksToShift, 1);
  }

  // 3. Update the dragged task's status and position
  const { error: updateError } = await (supabase
    .from('project_tasks') as ReturnType<typeof supabase.from>)
    .update({
      status: newStatus,
      position: newPosition,
      updated_at: new Date().toISOString(),
    } as Record<string, unknown>)
    .eq('id', taskId);

  if (updateError) throw updateError;

  // Log status change activity if status changed (fire-and-forget)
  if (!isSameColumn) {
    logTaskActivity(taskId, organizationId, 'status_changed', {
      from_status: oldStatus,
      to_status: newStatus,
    }).catch(() => {});
  }
}
