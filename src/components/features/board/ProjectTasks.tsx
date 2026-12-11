/**
 * ProjectTasks Component
 *
 * Displays and manages project tasks with assignee support
 */

import { useState } from 'react';
import { format } from 'date-fns';
import { parseLocalDate } from '@/lib/utils';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { EmptyTab, addButton } from './detailRows';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  useProjectTasks,
  useCreateProjectTask,
  useDeleteProjectTask,
  useUpdateTaskStatus,
  useUpdateTaskPriority,
  useAssignTask,
} from '@/hooks/useProjectTasks';
import { useTaskBoardColumns } from '@/hooks/useTaskBoardColumns';
import { useOrganizationMembers } from '@/hooks/queries/useOrganization';
import { useUser } from '@/auth';
import type {
  ProjectTask,
  TaskPriority,
} from '@/lib/types/projectTasks';
import {
  taskStatusLabel,
  isTaskDone,
  toggledTaskStatus,
  TASK_STATUS_COLORS,
  TASK_PRIORITY_LABELS,
  TASK_PRIORITY_COLORS,
} from '@/lib/types/projectTasks';
import {
  Plus as PlusIcon,
  DotsThreeVertical,
  Trash,
  Calendar,
  CheckSquare,
  Flag,
  User,
} from '@phosphor-icons/react';
import { TaskDeleteDialog } from '@/components/features/board/task-detail/TaskDeleteDialog';
import { TaskPanelHost } from '@/components/features/board/task-detail/TaskPanelHost';

interface ProjectTasksProps {
  projectId: string;
  organizationId: string;
  projectName?: string;
}

export function ProjectTasks({ projectId, organizationId, projectName }: ProjectTasksProps) {
  const [isAdding, setIsAdding] = useState(false);
  // Stands in for the project window while open; closing it lands back on the project.
  const [openTask, setOpenTask] = useState<ProjectTask | null>(null);
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('Medium');
  const [dueDate, setDueDate] = useState('');
  const [assigneeId, setAssigneeId] = useState<string>('');
  const [deleteTaskDialog, setDeleteTaskDialog] = useState<{ open: boolean; task: ProjectTask | null }>({
    open: false,
    task: null,
  });

  const user = useUser();
  const { data: members = [] } = useOrganizationMembers(organizationId);
  const { data: tasks = [], isLoading } = useProjectTasks(projectId);
  const { data: columns = [] } = useTaskBoardColumns(organizationId);
  const label = (slug: string) => taskStatusLabel(slug, columns);
  const createTask = useCreateProjectTask(organizationId, projectId);
  const deleteTask = useDeleteProjectTask(organizationId, projectId);
  const updateStatus = useUpdateTaskStatus(organizationId, projectId);
  const updatePriority = useUpdateTaskPriority(organizationId, projectId);
  const assignTask = useAssignTask(organizationId, projectId);

  // Filter active members for assignee dropdown
  const activeMembers = members.filter(m => m.status === 'Active');

  const handleSubmit = async () => {
    if (!title.trim()) return;

    await createTask.mutateAsync({
      project_id: projectId,
      title: title.trim(),
      priority,
      due_date: dueDate || undefined,
      assigned_to: assigneeId && assigneeId !== 'unassigned' ? assigneeId : undefined,
    });

    setTitle('');
    setPriority('Medium');
    setDueDate('');
    setAssigneeId('');
    setIsAdding(false);
  };

  const handleToggleComplete = (task: ProjectTask) => {
    updateStatus.mutate({ taskId: task.id, status: toggledTaskStatus(task.status) });
  };

  const getInitials = (name?: string) => {
    if (!name) return '?';
    return name
      .split(' ')
      .map((n) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  // Group tasks by status
  // Open tasks in any other column (pending, custom) sit with To-Do.
  const doneTasks = tasks.filter((t: ProjectTask) => isTaskDone(t.status));
  const inProgressTasks = tasks.filter((t: ProjectTask) => t.status === 'in_progress');
  const todoTasks = tasks.filter((t: ProjectTask) => !isTaskDone(t.status) && t.status !== 'in_progress');

  if (isLoading) {
    return (
      <div className="text-center py-4 text-sm text-[var(--content-muted-text)]">
        Loading tasks...
      </div>
    );
  }

  const TaskItem = ({ task }: { task: ProjectTask }) => (
    <div
      onClick={() => setOpenTask(task)}
      className={`flex cursor-pointer items-start gap-3 py-2 px-3 rounded-[var(--radius-menu)] hover:bg-[var(--accent-cream)] group ${
        isTaskDone(task.status) ? 'opacity-60' : ''
      }`}
    >
      {/* The title's line box is 24px (inherited) and its 14px text sits on the 16px baseline, low in that box; 1px more lines them up. */}
      <span className="mt-px flex h-6 items-center">
        <Checkbox
          checked={isTaskDone(task.status)}
          onCheckedChange={() => handleToggleComplete(task)}
          onClick={(e) => e.stopPropagation()}
        />
      </span>
      <div className="flex-1 min-w-0">
        <div>
          {/* The keyboard's way in; the click itself is handled by the row. */}
          <button
            type="button"
            className={`rounded-sm text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              isTaskDone(task.status) ? 'line-through text-[var(--content-muted-text)]' : 'text-[var(--content-header-text)]'
            }`}
          >
            {task.title}
          </button>
        </div>
        {task.description && (
          <p className="mt-0.5 line-clamp-2 text-xs text-[var(--content-muted-text)]">{task.description}</p>
        )}
        <div className="flex flex-wrap items-center gap-3 mt-1">
          {task.priority && (
            <Badge
              variant="outline"
              className={`text-xs px-1.5 py-0 ${TASK_PRIORITY_COLORS[task.priority]}`}
            >
              <Flag className="w-2.5 h-2.5 mr-0.5" />
              {TASK_PRIORITY_LABELS[task.priority]}
            </Badge>
          )}
          {task.due_date && (
            <span className="text-xs text-[var(--content-muted-text)] flex items-center gap-1">
              <Calendar className="w-3 h-3" />
              {format(parseLocalDate(task.due_date), 'MMM d')}
            </span>
          )}
          {task.assignee && (
            <div className="flex items-center gap-1">
              <Avatar className="h-4 w-4">
                <AvatarFallback className="bg-[var(--accent-cream)] text-[var(--brand-coral-ink)] text-[8px]">
                  {getInitials(task.assignee.full_name)}
                </AvatarFallback>
              </Avatar>
              <span className="text-xs text-[var(--content-muted-text)]">{task.assignee.full_name}</span>
            </div>
          )}
        </div>
      </div>
      {/* Menu clicks (portaled, but they still bubble in React) mustn't open the task. */}
      <div onClick={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="p-1 hover:bg-[var(--accent-cream)] rounded opacity-0 group-hover:opacity-100 transition-opacity">
            <DotsThreeVertical className="w-4 h-4 text-[var(--content-muted-text)]" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onClick={() => updateStatus.mutate({ taskId: task.id, status: 'todo' })}
            disabled={task.status === 'todo'}
          >
            Move to {label('todo')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => updateStatus.mutate({ taskId: task.id, status: 'in_progress' })}
            disabled={task.status === 'in_progress'}
          >
            Move to {label('in_progress')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => updateStatus.mutate({ taskId: task.id, status: 'done' })}
            disabled={isTaskDone(task.status)}
          >
            Move to {label('done')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => setDeleteTaskDialog({ open: true, task })}
            className="text-red-600"
          >
            <Trash className="w-4 h-4 mr-2" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      </div>
    </div>
  );

  return (
    // A task reads in one glance; full-width rows strand the menu far from the title.
    <div className="max-w-[640px] space-y-3">
      {/* Add Task Form */}
      {isAdding && (
        <div className="pt-2">
          <div className="rounded-[var(--radius-menu)] border border-[var(--line)] bg-[var(--content-bg)] p-4 space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--content-muted-text)]">Task Name</label>
              <Input
                placeholder="What needs to happen?"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="text-sm"
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--content-muted-text)]">Assign To</label>
              <Select value={assigneeId} onValueChange={setAssigneeId}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue placeholder="Select team member..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unassigned">
                    <span className="text-[var(--content-muted-text)]">Unassigned</span>
                  </SelectItem>
                  {activeMembers.map((member) => (
                    <SelectItem key={member.user_id} value={member.user_id}>
                      <div className="flex items-center gap-2">
                        <User className="w-3 h-3" />
                        {member.full_name || member.email}
                        {member.user_id === user?.id && ' (You)'}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--content-muted-text)]">Priority</label>
                <Select value={priority} onValueChange={(v) => setPriority(v as TaskPriority)}>
                  <SelectTrigger className="h-9 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(TASK_PRIORITY_LABELS) as TaskPriority[]).map((p) => (
                      <SelectItem key={p} value={p}>
                        {TASK_PRIORITY_LABELS[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--content-muted-text)]">Due Date</label>
                <Input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="h-9 text-sm"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <Button
                onClick={handleSubmit}
                disabled={!title.trim() || createTask.isPending}
                size="sm"
                variant="default"
                className="flex-1"
              >
                {createTask.isPending ? 'Adding...' : 'Add Task'}
              </Button>
              <Button
                onClick={() => {
                  setIsAdding(false);
                  setTitle('');
                  setPriority('Medium');
                  setDueDate('');
                  setAssigneeId('');
                }}
                size="sm"
                variant="ghost"
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Tasks List */}
      {tasks.length === 0 ? (
        <EmptyTab icon={CheckSquare} text="No tasks yet" />
      ) : (
        <div className="space-y-4">
          {/* To Do */}
          {todoTasks.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <Badge variant="outline" className={TASK_STATUS_COLORS['todo']}>
                  {label('todo')}
                </Badge>
                <span className="text-xs text-[var(--content-muted-text)]">{todoTasks.length}</span>
              </div>
              <div className="border rounded-[var(--radius-menu)] divide-y">
                {todoTasks.map((task: ProjectTask) => (
                  <TaskItem key={task.id} task={task} />
                ))}
              </div>
            </div>
          )}

          {/* In Progress */}
          {inProgressTasks.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <Badge variant="outline" className={TASK_STATUS_COLORS['in_progress']}>
                  {label('in_progress')}
                </Badge>
                <span className="text-xs text-[var(--content-muted-text)]">{inProgressTasks.length}</span>
              </div>
              <div className="border rounded-[var(--radius-menu)] divide-y">
                {inProgressTasks.map((task: ProjectTask) => (
                  <TaskItem key={task.id} task={task} />
                ))}
              </div>
            </div>
          )}

          {/* Done */}
          {doneTasks.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <Badge variant="outline" className={TASK_STATUS_COLORS['done']}>
                  {label('done')}
                </Badge>
                <span className="text-xs text-[var(--content-muted-text)]">{doneTasks.length}</span>
              </div>
              <div className="border rounded-[var(--radius-menu)] divide-y">
                {doneTasks.map((task: ProjectTask) => (
                  <TaskItem key={task.id} task={task} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Add Task Button */}
      {!isAdding && (
        <div className={tasks.length === 0 ? 'flex justify-center' : 'pt-2'}>
          <Button onClick={() => setIsAdding(true)} size="sm" variant="outline" className={addButton}>
            <PlusIcon className="w-4 h-4" />
            Add task
          </Button>
        </div>
      )}

      {/* Delete Task Confirmation Dialog */}
      <TaskDeleteDialog
        open={deleteTaskDialog.open}
        onOpenChange={(open) => setDeleteTaskDialog({ open, task: open ? deleteTaskDialog.task : null })}
        onConfirm={() => {
          if (deleteTaskDialog.task) {
            deleteTask.mutate(deleteTaskDialog.task.id);
            setDeleteTaskDialog({ open: false, task: null });
          }
        }}
        taskTitle={deleteTaskDialog.task?.title || ''}
        taskReference={deleteTaskDialog.task?.reference ?? undefined}
      />

      {openTask && <TaskPanelHost task={openTask} organizationId={organizationId} onClose={() => setOpenTask(null)} backTo={projectName} />}
    </div>
  );
}
