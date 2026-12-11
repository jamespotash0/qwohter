// The task panel with its own data and saving, for opening a task outside the task board (the project window).
import { useState } from 'react';
import { queryClient } from '@/lib/queryClient';
import { updateProjectTask, updateTaskStatus, deleteProjectTask } from '@/services/projectTasksService';
import { notifyTaskAssignees } from '@/services/notificationService';
import { useTaskBoardColumns } from '@/hooks/useTaskBoardColumns';
import { useOrganizationMembers } from '@/hooks/queries/useOrganization';
import { useProjects } from '@/hooks/queries/useBoard';
import { useTaskPanel } from '@/hooks/useTaskPanel';
import { useUser } from '@/auth';
import { attempt } from '../failed';
import { TaskDetailOverlay } from './TaskDetailOverlay';
import type { ProjectTask } from '@/lib/types/projectTasks';

export function TaskPanelHost({ task: initial, organizationId, onClose, backTo }: {
  task: ProjectTask;
  organizationId: string;
  onClose: () => void;
  backTo?: string;
}) {
  const user = useUser();
  const [task, setTask] = useState(initial);
  const { data: columns = [] } = useTaskBoardColumns(organizationId);
  const { data: members = [] } = useOrganizationMembers(organizationId);
  const { data: projects = [] } = useProjects(organizationId, !!organizationId);
  const activeMembers = members.filter((m) => m.status === 'Active');
  const panel = useTaskPanel(task, organizationId, user, activeMembers);

  // Both lists show this task: the project's and the task board's.
  const refresh = (projectId: string | null) => {
    queryClient.invalidateQueries({ queryKey: ['organization-tasks', organizationId] });
    if (projectId) queryClient.invalidateQueries({ queryKey: ['project-tasks', projectId] });
  };

  // Throws, like the task board's: the panel reports failures itself.
  const update = async (taskId: string, updates: Partial<ProjectTask>) => {
    const before = task;
    setTask((t) => ({ ...t, ...updates }));
    try {
      await updateProjectTask(taskId, updates as never);
    } catch (e) {
      setTask(before);
      throw e;
    } finally {
      refresh(task.project_id);
    }
  };

  const assign = async (picked: string[]) => {
    // A task always belongs to someone: unassigning everyone hands it back to its creator.
    const ids = picked.length ? picked : [task.created_by];
    if (!await attempt('update the assignees', () => update(task.id, { assignee_ids: ids, assigned_to: ids[0] ?? null }))) return;
    const me = activeMembers.find((m) => m.user_id === user?.id);
    if (user) notifyTaskAssignees({
      organizationId, taskId: task.id, taskTitle: task.title, assignedById: user.id,
      assignedByName: me?.full_name || user.email || 'Someone',
      userIds: ids.filter((id) => !(task.assignee_ids ?? []).includes(id)),
    });
  };

  return (
    <TaskDetailOverlay
      task={task}
      columns={columns}
      members={activeMembers}
      projects={projects}
      currentUserId={user?.id}
      onClose={onClose}
      backTo={backTo}
      onUpdate={update}
      onAssign={assign}
      onDelete={async (taskId) => {
        await attempt('delete the task', () => deleteProjectTask(taskId));
        refresh(task.project_id);
        onClose();
      }}
      onStatusChange={(taskId, status) => {
        setTask((t) => ({ ...t, status }));
        attempt('move the task', () => updateTaskStatus(taskId, status as never)).then(() => refresh(task.project_id));
      }}
      onLinkProject={async (taskId, projectId) => {
        await attempt('link the project', () => update(taskId, { project_id: projectId }));
        refresh(projectId);
      }}
      {...panel}
    />
  );
}
