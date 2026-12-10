// Task board: columns of the org's tasks, filtered by person and search, and the task panel.

import { useState, useRef, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageContent } from '@/components/common/layout';
import { toast } from '@/components/ui/sonner';
import {
  useOrganizationTasks,
  useCreateProjectTask,
  useReorderTask,
} from '@/hooks/useProjectTasks';
import {
  useTaskBoardColumns,
  useCreateTaskBoardColumn,
  useUpdateTaskBoardColumn,
  useDeleteTaskBoardColumn,
  useReorderTaskBoardColumns,
} from '@/hooks/useTaskBoardColumns';
import { useOrganizationMembers, useCurrentOrganization } from '@/hooks/queries/useOrganization';
import { useProjects } from '@/hooks/queries/useBoard';
import { useUser } from '@/auth';
import { AddTaskCard, type NewTask } from '@/components/features/board/AddTaskCard';
import { TaskCard } from '@/components/features/board/TaskCard';
import { TaskFilterBar } from '@/components/features/board/TaskFilterBar';
import { activeFilterCount, matchesFilters, NO_FILTERS, type TaskFilters } from '@/components/features/board/taskFilters';
import { BoardColumnHeader } from '@/components/features/board/BoardColumnHeader';
import { AddColumnCard } from '@/components/features/board/AddColumnCard';
import { attempt } from '@/components/features/board/failed';
import { useBoardDrag } from '@/hooks/useBoardDrag';
import { useTaskPanel } from '@/hooks/useTaskPanel';
import { TaskDetailOverlay } from '@/components/features/board/task-detail';
import {
  notifyTaskCommentMention,
  notifyTaskAssignees,
} from '@/services/notificationService';
import { TaskDeleteDialog } from '@/components/features/board/task-detail/TaskDeleteDialog';
import { getTaskReminders, type TaskReminder } from '@/services/scheduledNotificationsService';
import type { ProjectTask } from '@/lib/types/projectTasks';
import type { TaskBoardColumn } from '@/lib/types/taskBoardColumns';
import { Plus } from '@phosphor-icons/react';

export default function TaskBoard() {
  const user = useUser();
  const { organization } = useCurrentOrganization(user?.id || '');
  const organizationId = organization?.id || '';

  // URL-based task selection (like Jira's ?selectedIssue=TASK-123)
  const [searchParams, setSearchParams] = useSearchParams();
  const taskFromUrl = searchParams.get('task');

  // Fetch columns, tasks, and projects
  const { data: columns = [], isLoading: columnsLoading } = useTaskBoardColumns(organizationId);
  const { data: tasks = [], isLoading: tasksLoading } = useOrganizationTasks(organizationId);
  const { data: members = [] } = useOrganizationMembers(organizationId);
  const { data: projects = [] } = useProjects(organizationId, !!organizationId);
  const createTask = useCreateProjectTask(organizationId, '');
  const reorderTask = useReorderTask(organizationId);
  const createColumn = useCreateTaskBoardColumn(organizationId);
  const updateColumn = useUpdateTaskBoardColumn(organizationId);
  const deleteColumn = useDeleteTaskBoardColumn(organizationId);
  const reorderColumns = useReorderTaskBoardColumns(organizationId);

  // State for adding task
  const [addingToColumn, setAddingToColumn] = useState<string | null>(null);
  // Whose tasks the board shows: 'all' or a user id. Opens on your own, then remembers your last pick.
  const [picked, setPicked] = useState(() => localStorage.getItem('taskBoard.viewing'));
  const setViewing = (v: string) => { setPicked(v); localStorage.setItem('taskBoard.viewing', v); };
  const [filters, setFilters] = useState(NO_FILTERS);

  // State for task detail overlay
  const [selectedTask, setSelectedTask] = useState<ProjectTask | null>(null);
  // Track if user manually closed (to prevent useEffect from re-opening)
  const userClosedRef = useRef(false);

  // State for task reminders (from scheduled_notifications)
  const [taskReminders, setTaskReminders] = useState<Map<string, TaskReminder>>(new Map());

  // Fetch reminders for all tasks
  useEffect(() => {
    const fetchReminders = async () => {
      if (tasks.length > 0) {
        const taskIds = tasks.map(t => t.id);
        const reminders = await getTaskReminders(taskIds);
        setTaskReminders(reminders);
      }
    };
    fetchReminders();
  }, [tasks]);

  // Open task from URL param on load (e.g., ?task=TASK-123)
  useEffect(() => {
    // Don't re-open if user just closed the overlay
    if (userClosedRef.current) {
      userClosedRef.current = false;
      return;
    }
    // Also switches tasks when a notification link arrives while another is open.
    if (taskFromUrl && tasks.length > 0 && selectedTask?.reference !== taskFromUrl && selectedTask?.id !== taskFromUrl) {
      // Try to find by reference first, then by ID
      const foundTask = tasks.find(
        (t) => t.reference === taskFromUrl || t.id === taskFromUrl
      );
      if (foundTask) {
        setSelectedTask(foundTask);
      }
    }
  }, [taskFromUrl, tasks, selectedTask]);

  // Helper to open task and update URL
  const openTaskOverlay = (task: ProjectTask) => {
    setSelectedTask(task);
    setSearchParams({ task: task.reference || task.id });
  };

  // Helper to close task and clear URL
  const closeTaskOverlay = () => {
    userClosedRef.current = true;
    setSelectedTask(null);
    // Clear the task param from URL
    searchParams.delete('task');
    setSearchParams(searchParams);
  };


  // State for delete task dialog
  const [deleteTaskDialog, setDeleteTaskDialog] = useState<{ open: boolean; task: ProjectTask | null }>({
    open: false,
    task: null,
  });

  // State for new column


  // State for column editing
  const [collapsedColumns, setCollapsedColumns] = useState<Set<string>>(new Set());

  const activeMembers = members.filter(m => m.status === 'Active');
  // A saved pick of someone who has since left falls back to your own tasks.
  const viewing = picked === 'all' || activeMembers.some(m => m.user_id === picked) ? picked! : user?.id ?? 'all';
  const panel = useTaskPanel(selectedTask, organizationId, user, activeMembers);
  const myName = activeMembers.find(m => m.user_id === user?.id)?.full_name || user?.email || 'Someone';
  const isLoading = columnsLoading || tasksLoading;

  const fullFilters = { ...filters, person: viewing };
  const isShown = (task: ProjectTask) => matchesFilters(task, fullFilters);
  const shownCount = tasks.filter(isShown).length;
  const updateFilters = ({ person, ...rest }: Partial<TaskFilters>) => {
    if (person) setViewing(person);
    setFilters(f => ({ ...f, ...rest }));
  };

  const getTasksByStatus = (status: string, all = false) => {
    return tasks
      .filter((task: ProjectTask) => task.status === status && (all || isShown(task)))
      .sort((a: ProjectTask, b: ProjectTask) => (a.position ?? 0) - (b.position ?? 0));
  };

  const {
    draggedTask,
    dragOverColumn,
    dragOverCard,
    draggedColumnId,
    dragOverColumnId,
    columnDropSide,
    handleDragStart,
    handleDragOver,
    handleDragLeave,
    handleCardDragOver,
    handleCardDragLeave,
    handleDrop,
    handleColumnDragStart,
    handleColumnDragOver,
    handleColumnDragLeave,
    handleColumnDrop,
  } = useBoardDrag({
    tasks, columns, columnTasks: (status) => getTasksByStatus(status, true),
    reorderTask: reorderTask.mutateAsync, reorderColumns: reorderColumns.mutateAsync,
  });

  const handleStatusUpdate = (taskId: string, newStatus: string, projectId: string | null) => attempt('move the task', async () => {
    const { updateTaskStatus } = await import('@/services/projectTasksService');
    await updateTaskStatus(taskId, newStatus as any);
    const { queryClient } = await import('@/lib/queryClient');
    queryClient.invalidateQueries({ queryKey: ['organization-tasks', organizationId] });
    if (projectId) {
      queryClient.invalidateQueries({ queryKey: ['project-tasks', projectId] });
    }
  });

  const handleDeleteTask = (taskId: string, projectId: string | null) => attempt('delete the task', async () => {
    const { deleteProjectTask } = await import('@/services/projectTasksService');
    await deleteProjectTask(taskId);
    const { queryClient } = await import('@/lib/queryClient');
    queryClient.invalidateQueries({ queryKey: ['organization-tasks', organizationId] });
    if (projectId) {
      queryClient.invalidateQueries({ queryKey: ['project-tasks', projectId] });
    }
  });

  // Throws, so callers decide how to report: the panel and the card wrappers below both use attempt().
  const handleUpdateTask = async (taskId: string, updates: Partial<ProjectTask>) => {
    const { updateProjectTask } = await import('@/services/projectTasksService');
    await updateProjectTask(taskId, updates as any);
    const { queryClient } = await import('@/lib/queryClient');
    queryClient.invalidateQueries({ queryKey: ['organization-tasks', organizationId] });
  };

  // Saves the assignee list and tells anyone newly added.
  const handleQuickAssign = async (task: ProjectTask, picked: string[]) => {
    // A task always belongs to someone: unassigning everyone hands it back to its creator.
    const ids = picked.length ? picked : [task.created_by];
    if (!await attempt('update the assignees', () => handleUpdateTask(task.id, { assignee_ids: ids }))) return;
    setSelectedTask(prev => prev?.id === task.id ? { ...prev, assignee_ids: ids, assigned_to: ids[0] ?? null } : prev);
    if (user) notifyTaskAssignees({
      organizationId, taskId: task.id, taskTitle: task.title, assignedById: user.id, assignedByName: myName,
      userIds: ids.filter(id => !(task.assignee_ids ?? []).includes(id)),
    });
  };

  const quickUpdate = (taskId: string, updates: Partial<ProjectTask>) =>
    attempt('update the task', () => handleUpdateTask(taskId, updates));

  const handleLinkProject = async (taskId: string, projectId: string | null) => {
    if (!await attempt('link the job', () => handleUpdateTask(taskId, { project_id: projectId }))) return;
    // Update selected task for UI
    if (selectedTask?.id === taskId) {
      const linkedProject = projectId ? projects.find(p => p.id === projectId) : undefined;
      const projectData = linkedProject ? {
        id: linkedProject.id,
        proposal: linkedProject.proposal ? {
          project_name: linkedProject.proposal.project_name ?? undefined,
          proposal_number: linkedProject.proposal.proposal_number ?? undefined,
        } : undefined,
      } : null;

      setSelectedTask(prev => prev ? {
        ...prev,
        project_id: projectId,
        project: projectData,
      } : null);
    }
  };


  const handleAddTask = async (columnSlug: string, input: NewTask, mentions: string[]) => {
    let task: ProjectTask | undefined;
    const ok = await attempt('create the task', async () => {
      task = await createTask.mutateAsync({ project_id: null, status: columnSlug, ...input });
    });
    if (!ok || !task || !user) return;
    if (mentions.length > 0) notifyTaskCommentMention({
      organizationId, taskId: task.id, taskTitle: task.title, taskReference: task.reference || undefined,
      commentId: '', commentContent: input.description ?? '', commenterName: myName, commenterId: user.id,
      mentionedUserIds: mentions, where: 'a new task',
    }).catch(console.error);
    notifyTaskAssignees({
      organizationId, taskId: task.id, taskTitle: task.title, assignedById: user.id, assignedByName: myName,
      userIds: input.assignee_ids,
    });
    setAddingToColumn(null);
  };

  const toggleColumnCollapse = (columnId: string) => {
    setCollapsedColumns(prev => {
      const newSet = new Set(prev);
      if (newSet.has(columnId)) {
        newSet.delete(columnId);
      } else {
        newSet.add(columnId);
      }
      return newSet;
    });
  };

  const handleDeleteColumn = async (columnId: string, columnSlug: string) => {
    const tasksInColumn = getTasksByStatus(columnSlug, true);
    if (tasksInColumn.length > 0) {
      toast.error('Move or delete the tasks in this column first.');
      return;
    }
    await attempt('delete the column', () => deleteColumn.mutateAsync(columnId));
  };

  if (isLoading) {
    return (
      <PageContent
        title="Task Board"
        showPageHeader={true}
      >
        <div className="flex gap-4 pt-2 px-1" aria-busy="true" aria-label="Loading tasks">
          {[0, 1, 2].map(i => (
            <div key={i} className="w-72 h-64 rounded-lg bg-gray-100 animate-pulse" />
          ))}
        </div>
      </PageContent>
    );
  }

  return (
    <PageContent
      title="Task Board"
      showPageHeader={true}
      contentClassName="overflow-hidden"
    >
      <TaskFilterBar
        filters={fullFilters}
        onChange={updateFilters}
        members={activeMembers}
        currentUserId={user?.id}
        projects={projects}
        shown={shownCount}
      />
      {/* One board, like Jira: lanes 8px apart on a shared surface, each running the full height. */}
      <div className="flex gap-2 overflow-x-auto pb-2 min-h-0 flex-1">
        {columns
          .sort((a, b) => a.position - b.position)
          .map((column: TaskBoardColumn) => {
          const columnTasks = getTasksByStatus(column.slug);
          const isDragOver = dragOverColumn === column.slug;
          const isCollapsed = collapsedColumns.has(column.id);

          return (
            <div
              key={column.id}
              className="flex flex-col relative h-full"
              onDragOver={(e) => handleColumnDragOver(e, column.id)}
              onDragLeave={handleColumnDragLeave}
              onDrop={(e) => handleColumnDrop(e, column.id)}
            >
              {/* Column drop indicators */}
              {dragOverColumnId === column.id && columnDropSide === 'left' && (
                <div className="absolute -left-1.5 top-0 bottom-0 w-0.5 bg-[var(--brand-coral)] z-10" />
              )}
              {dragOverColumnId === column.id && columnDropSide === 'right' && (
                <div className="absolute -right-1.5 top-0 bottom-0 w-0.5 bg-[var(--brand-coral)] z-10" />
              )}

              <div
                className={`flex-shrink-0 transition-all duration-300 ease-in-out rounded-lg overflow-hidden flex flex-col h-full ${
                  isCollapsed ? 'w-12' : 'w-72'
                } ${draggedColumnId === column.id ? 'opacity-40 border-2 border-dashed border-[var(--content-muted-text)]' : ''} ${
                  isDragOver && !draggedColumnId ? 'ring-2 ring-[var(--brand-coral)]' : ''
                }`}
                // A faint wash of the column's own colour tells columns apart without a strip.
                style={draggedColumnId === column.id ? undefined : { backgroundColor: `color-mix(in srgb, ${column.color} 7%, rgb(243 244 246 / 0.7))` }}
                onDragOver={(e) => handleDragOver(e, column.slug)}
                onDragLeave={handleDragLeave}
                onDrop={(e) => handleDrop(e, column.slug)}
              >
                <BoardColumnHeader
                  column={column}
                  taskCount={columnTasks.length}
                  collapsed={isCollapsed}
                  onToggle={() => toggleColumnCollapse(column.id)}
                  onRename={(name) => attempt('rename the column', () => updateColumn.mutateAsync({ columnId: column.id, input: { name } }))}
                  onColor={(color) => attempt('change the colour', () => updateColumn.mutateAsync({ columnId: column.id, input: { color } }))}
                  onDelete={() => handleDeleteColumn(column.id, column.slug)}
                  onDragStart={(e) => handleColumnDragStart(e, column.id)}
                />

                {/* Tasks List */}
                {!isCollapsed && (
                  <div className="flex-1 overflow-y-auto p-2 flex flex-col min-h-[120px]">
                    {/* Task Cards */}
                    <div className="space-y-2">
                    {columnTasks.length === 0 && !draggedTask && addingToColumn !== column.slug && (
                      <p className="mx-auto max-w-[12rem] py-4 text-center text-xs leading-4 text-[var(--content-muted-text)] text-balance">
                        {viewing !== 'all' || activeFilterCount(fullFilters) ? 'No matching tasks' : 'Nothing here yet'}
                      </p>
                    )}
                    {columnTasks.map((task: ProjectTask) => (
                      <div key={task.id} className="relative">
                        {dragOverCard === task.id && draggedTask !== task.id && (
                          <div className="h-0.5 bg-[var(--brand-coral)] rounded-full mb-2" />
                        )}
                        <TaskCard
                          task={task}
                          members={activeMembers}
                          projects={projects}
                          reminder={taskReminders.get(task.id)}
                          isDragged={draggedTask === task.id}
                          onOpen={() => openTaskOverlay(task)}
                          onDelete={() => setDeleteTaskDialog({ open: true, task })}
                          onPriority={(priority) => quickUpdate(task.id, { priority })}
                          onDueDate={(due_date) => quickUpdate(task.id, { due_date })}
                          onAssign={(ids) => handleQuickAssign(task, ids)}
                          onLinkProject={(projectId) => handleLinkProject(task.id, projectId)}
                          onDragStart={(e) => handleDragStart(e, task.id)}
                          onDragOver={(e) => handleCardDragOver(e, task.id)}
                          onDragLeave={handleCardDragLeave}
                        />
                      </div>
                    ))}
                    </div>

                    {/* Add Task Form - at bottom of column (hidden during drag) */}
                    <div className="mt-2">
                    {!draggedTask && addingToColumn === column.slug ? (
                      <AddTaskCard
                        members={activeMembers}
                        isPending={createTask.isPending}
                        onCreate={(input, mentions) => handleAddTask(column.slug, input, mentions)}
                        onCancel={() => setAddingToColumn(null)}
                      />
                    ) : (
                      <button
                        onClick={() => setAddingToColumn(column.slug)}
                        className="w-full py-2 text-sm text-[var(--content-header-text)] hover:text-[var(--content-header-text)] hover:bg-gray-100 rounded-lg flex items-center justify-center gap-1 transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        Create
                      </button>
                    )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        <AddColumnCard
          isPending={createColumn.isPending}
          onAdd={(name, color) => attempt('add the column', () => createColumn.mutateAsync({ name, color }))}
        />
      </div>

      {/* Task Detail Overlay */}
      {selectedTask && (
        <TaskDetailOverlay
          task={selectedTask}
          columns={columns}
          members={activeMembers}
          projects={projects}
          currentUserId={user?.id}
          organizationId={organizationId}
          onClose={closeTaskOverlay}
          onUpdate={handleUpdateTask}
          onAssign={(ids) => handleQuickAssign(selectedTask, ids)}
          onDelete={(taskId) => {
            handleDeleteTask(taskId, selectedTask.project_id);
            closeTaskOverlay();
          }}
          onStatusChange={(taskId, newStatus) => {
            handleStatusUpdate(taskId, newStatus, selectedTask.project_id);
            // Update selected task's status for UI
            setSelectedTask(prev => prev ? { ...prev, status: newStatus } : null);
          }}
          onLinkProject={handleLinkProject}
          {...panel}
        />
      )}

      {/* Delete Task Confirmation Dialog */}
      <TaskDeleteDialog
        open={deleteTaskDialog.open}
        onOpenChange={(open) => setDeleteTaskDialog({ open, task: open ? deleteTaskDialog.task : null })}
        onConfirm={() => {
          if (deleteTaskDialog.task) {
            handleDeleteTask(deleteTaskDialog.task.id, deleteTaskDialog.task.project_id);
          }
          setDeleteTaskDialog({ open: false, task: null });
        }}
        taskTitle={deleteTaskDialog.task?.title || ''}
        taskReference={deleteTaskDialog.task?.reference ?? undefined}
      />
    </PageContent>
  );
}
