// Project board: won jobs in workflow columns, built from the same parts as the task board.

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageContent } from '@/components/common/layout';
import { toast } from '@/components/ui/sonner';
import type { Project, UpdateBoardItemData } from '@/services/boardService';
import { useAttachments } from '@/hooks/queries/useAttachments';
import {
  useProjects,
  useWorkflowColumns,
  useUpdateProject,
  useDeleteProject,
  useCreateWorkflowColumn,
  useUpdateWorkflowColumn,
  useDeleteWorkflowColumn,
} from '@/hooks/queries/useBoard';
import { useUser } from '@/auth';
import { useCurrentOrganization } from '@/hooks/queries/useOrganization';
import { useBoardDrag } from '@/hooks/useBoardDrag';
import { BoardColumnHeader } from '@/components/features/board/BoardColumnHeader';
import { AddColumnCard } from '@/components/features/board/AddColumnCard';
import { ProjectCard } from '@/components/features/board/ProjectCard';
import { TaskFilterBar } from '@/components/features/board/TaskFilterBar';
import { matchesProjectFilters, NO_FILTERS, type TaskFilters } from '@/components/features/board/taskFilters';
import { ProjectDeleteDialog } from '@/components/features/board/ProjectDeleteDialog';
import { ProjectBoardOverlay } from '@/components/features/board/ProjectBoardOverlay';
import type { ProjectTab } from '@/components/features/board/ProjectOverview';

// The hooks toast their own failures; this only turns the outcome into the boolean the column parts want.
const ok = (p: Promise<unknown>) => p.then(() => true, () => false);

export default function Board() {
  const user = useUser();
  const { organization, role } = useCurrentOrganization(user?.id || '');
  const organizationId = organization?.id || '';
  const canManagePayments = role === 'Owner' || role === 'Admin';

  const [searchParams, setSearchParams] = useSearchParams();
  const projectFromUrl = searchParams.get('project');
  const tabFromUrl = (searchParams.get('tab') ?? undefined) as ProjectTab | undefined;

  const { data: projects = [], isLoading: projectsLoading } = useProjects(organizationId, !!organizationId);
  const { data: columns = [], isLoading: columnsLoading } = useWorkflowColumns(organizationId, !!organizationId);
  const updateProject = useUpdateProject(organizationId);
  const deleteProject = useDeleteProject(organizationId);
  const createColumn = useCreateWorkflowColumn(organizationId);
  const updateColumn = useUpdateWorkflowColumn(organizationId);
  const deleteColumn = useDeleteWorkflowColumn(organizationId);

  const [filters, setFilters] = useState<TaskFilters>(NO_FILTERS);
  const [collapsedColumns, setCollapsedColumns] = useState<Set<string>>(new Set());
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<Project | null>(null);
  const userClosedRef = useRef(false);

  // ?project=<id> opens the panel, so links from elsewhere land on the job.
  useEffect(() => {
    if (userClosedRef.current) {
      userClosedRef.current = false;
      return;
    }
    if (projectFromUrl && projectFromUrl !== selectedProjectId && projects.some((p) => p.id === projectFromUrl)) {
      setSelectedProjectId(projectFromUrl);
    }
  }, [projectFromUrl, projects, selectedProjectId]);

  const openProject = (project: Project) => {
    setSelectedProjectId(project.id);
    setSearchParams({ project: project.id });
  };
  const closeProject = () => {
    userClosedRef.current = true;
    setSelectedProjectId(null);
    searchParams.delete('project');
    searchParams.delete('tab');
    setSearchParams(searchParams);
  };

  // Derived from the list so the panel always shows fresh data.
  const selectedProject = selectedProjectId ? projects.find((p) => p.id === selectedProjectId) ?? null : null;
  const { data: attachments = [], refetch: refetchAttachments } = useAttachments('project', selectedProject?.id);

  const sortedColumns = [...columns].sort((a, b) => a.column_order - b.column_order);
  const save = (id: string, updates: UpdateBoardItemData) => updateProject.mutate({ id, updates });

  // Projects sit in a column by its name; board_order is 1-based, unset ones go last.
  const byColumn = (name: string, all = false) => projects
    .filter((p) => p.workflow_status === name && (all || matchesProjectFilters(p, filters)))
    .sort((a, b) => (a.board_order ?? Infinity) - (b.board_order ?? Infinity));

  // Renumbers the target column (and the one left behind) so board_order stays 1, 2, 3…
  const moveProject = async ({ itemId, newColumn, newPosition }: { itemId: string; newColumn: string; newPosition: number }) => {
    const dragged = projects.find((p) => p.id === itemId);
    if (!dragged) return;
    const target = byColumn(newColumn, true);
    const from = target.findIndex((p) => p.id === itemId);
    const order = target.filter((p) => p.id !== itemId);
    order.splice(from >= 0 && from < newPosition ? newPosition - 1 : newPosition, 0, dragged);
    order.forEach((p, i) => {
      if (p.id === itemId) save(p.id, { workflow_status: newColumn, board_order: i + 1 });
      else if (p.board_order !== i + 1) save(p.id, { board_order: i + 1 });
    });
    if (dragged.workflow_status !== newColumn) {
      byColumn(dragged.workflow_status, true).filter((p) => p.id !== itemId)
        .forEach((p, i) => { if (p.board_order !== i + 1) save(p.id, { board_order: i + 1 }); });
    }
  };

  const reorderColumns = async (ids: string[]) => {
    ids.forEach((id, i) => {
      if (columns.find((c) => c.id === id)?.column_order !== i + 1) updateColumn.mutate({ id, updates: { column_order: i + 1 } });
    });
  };

  const drag = useBoardDrag({
    items: projects,
    columns: sortedColumns.map((c) => ({ id: c.id, order: c.column_order })),
    itemColumn: (p) => p.workflow_status,
    itemPosition: (p) => byColumn(p.workflow_status, true).findIndex((x) => x.id === p.id),
    columnItems: (name) => byColumn(name, true),
    moveItem: moveProject,
    reorderColumns,
    noun: 'move the project',
  });

  // Projects point at a column by name, so a rename carries them along.
  const renameColumn = async (id: string, oldName: string, name: string) => {
    if (!await ok(updateColumn.mutateAsync({ id, updates: { name } }))) return false;
    byColumn(oldName, true).forEach((p) => save(p.id, { workflow_status: name }));
    return true;
  };

  const removeColumn = (id: string, name: string) => {
    if (byColumn(name, true).length) {
      toast.error('Move or delete the projects in this column first.');
      return;
    }
    deleteColumn.mutate(id);
  };

  const toggleColumn = (id: string) => setCollapsedColumns((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  if (projectsLoading || columnsLoading) {
    return (
      <PageContent title="Project Board" showPageHeader>
        <div className="flex gap-4 pt-2 px-1" aria-busy="true" aria-label="Loading projects">
          {[0, 1, 2].map((i) => <div key={i} className="w-80 h-64 rounded-lg bg-gray-100 animate-pulse" />)}
        </div>
      </PageContent>
    );
  }

  return (
    <PageContent title="Project Board" showPageHeader contentClassName="overflow-hidden">
      <TaskFilterBar
        filters={filters}
        onChange={(next) => setFilters((f) => ({ ...f, ...next }))}
        members={[]}
        projects={[]}
        placeholder="Search job, client, proposal number"
      />
      {/* One board, like the task board: lanes 8px apart, each running the full height. */}
      <div className="flex gap-2 overflow-x-auto pb-2 min-h-0 flex-1">
        {sortedColumns.map((column, index) => {
          const columnProjects = byColumn(column.name);
          const isCollapsed = collapsedColumns.has(column.id);
          // Columns carry no "done" flag; the last stage is where finished jobs land.
          const isLast = index === sortedColumns.length - 1;
          return (
            <div
              key={column.id}
              className="flex flex-col relative h-full"
              onDragOver={(e) => drag.handleColumnDragOver(e, column.id)}
              onDragLeave={drag.handleColumnDragLeave}
              onDrop={(e) => drag.handleColumnDrop(e, column.id)}
            >
              {drag.dragOverColumnId === column.id && drag.columnDropSide && (
                <div className={`absolute ${drag.columnDropSide === 'left' ? '-left-1.5' : '-right-1.5'} top-0 bottom-0 w-0.5 bg-[var(--brand-coral)] z-10`} />
              )}
              <div
                className={`flex-shrink-0 transition-all duration-300 ease-in-out rounded-lg overflow-hidden flex flex-col h-full ${isCollapsed ? 'w-12' : 'w-80'} ${
                  drag.draggedColumnId === column.id ? 'opacity-40 border-2 border-dashed border-[var(--content-muted-text)]' : ''
                } ${drag.dragOverColumn === column.name && !drag.draggedColumnId ? 'ring-2 ring-[var(--brand-coral)]' : ''}`}
                style={drag.draggedColumnId === column.id ? undefined : { backgroundColor: `color-mix(in srgb, ${column.color ?? '#94A3B8'} 7%, rgb(243 244 246 / 0.7))` }}
                onDragOver={(e) => drag.handleDragOver(e, column.name)}
                onDragLeave={drag.handleDragLeave}
                onDrop={(e) => drag.handleDrop(e, column.name)}
              >
                <BoardColumnHeader
                  column={column}
                  taskCount={columnProjects.length}
                  collapsed={isCollapsed}
                  onToggle={() => toggleColumn(column.id)}
                  onRename={(name) => renameColumn(column.id, column.name, name)}
                  onColor={(color) => updateColumn.mutate({ id: column.id, updates: { color } })}
                  onDelete={() => removeColumn(column.id, column.name)}
                  onDragStart={(e) => drag.handleColumnDragStart(e, column.id)}
                />
                {!isCollapsed && (
                  <div className="flex-1 overflow-y-auto p-2 min-h-[120px] space-y-2">
                    {columnProjects.length === 0 && !drag.draggedItem && (
                      <p className="mx-auto max-w-[12rem] py-4 text-center text-xs leading-4 text-[var(--content-muted-text)] text-balance">
                        {isLast ? 'No projects completed yet' : 'No projects active yet'}
                      </p>
                    )}
                    {columnProjects.map((project) => (
                      <div key={project.id} className="relative">
                        {drag.dragOverCard === project.id && drag.draggedItem !== project.id && (
                          <div className="h-0.5 bg-[var(--brand-coral)] rounded-full mb-2" />
                        )}
                        <ProjectCard
                          project={project}
                          isDragged={drag.draggedItem === project.id}
                          onOpen={() => openProject(project)}
                          onDelete={() => setDeleteDialog(project)}
                          onPriority={(priority) => save(project.id, { priority })}
                          onDueDate={(completion_date) => save(project.id, { completion_date })}
                          onDragStart={(e) => drag.handleDragStart(e, project.id)}
                          onDragOver={(e) => drag.handleCardDragOver(e, project.id)}
                          onDragLeave={drag.handleCardDragLeave}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        <AddColumnCard
          isPending={createColumn.isPending}
          onAdd={(name, color) => ok(createColumn.mutateAsync({
            name, color, is_default: false,
            column_order: Math.max(0, ...columns.map((c) => c.column_order)) + 1,
          }))}
        />
      </div>

      {selectedProject && (
        <ProjectBoardOverlay
          project={selectedProject}
          organizationId={organizationId}
          attachments={attachments}
          onClose={closeProject}
          onUpdate={save}
          onAttachmentsChange={refetchAttachments}
          canManagePayments={canManagePayments}
          initialTab={tabFromUrl}
        />
      )}

      <ProjectDeleteDialog
        open={!!deleteDialog}
        onOpenChange={(open) => { if (!open) setDeleteDialog(null); }}
        onConfirm={() => {
          if (deleteDialog) deleteProject.mutate(deleteDialog.id);
          setDeleteDialog(null);
        }}
        projectName={deleteDialog?.proposal?.project_name || 'Untitled project'}
        proposalNumber={deleteDialog?.proposal?.proposal_number ?? undefined}
      />
    </PageContent>
  );
}
