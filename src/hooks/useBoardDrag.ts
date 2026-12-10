// Drag and drop on the task board: cards between and within columns, and columns among themselves.
import { useState, type DragEvent } from 'react';
import { attempt } from '@/components/features/board/failed';
import type { ProjectTask } from '@/lib/types/projectTasks';
import type { TaskBoardColumn } from '@/lib/types/taskBoardColumns';

interface Options {
  tasks: ProjectTask[];
  columns: TaskBoardColumn[];
  /** Every task in a column, filters ignored, so positions stay right while filtered. */
  columnTasks: (status: string) => ProjectTask[];
  reorderTask: (input: { taskId: string; newStatus: string; newPosition: number }) => Promise<unknown>;
  reorderColumns: (ids: string[]) => Promise<unknown>;
}

export function useBoardDrag({ tasks, columns, columnTasks: getColumnTasks, reorderTask, reorderColumns }: Options) {
  // Drag state for tasks (matches Board.tsx pattern)
  const [draggedTask, setDraggedTask] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [dragOverCard, setDragOverCard] = useState<string | null>(null);
  const [dropPosition, setDropPosition] = useState<'before' | 'after'>('before');

  // Drag state for columns
  const [draggedColumnId, setDraggedColumnId] = useState<string | null>(null);
  const [dragOverColumnId, setDragOverColumnId] = useState<string | null>(null);
  const [columnDropSide, setColumnDropSide] = useState<'left' | 'right' | null>(null);

  const handleDragStart = (e: DragEvent, taskId: string) => {
    e.dataTransfer.effectAllowed = 'move';
    setDraggedTask(taskId);
  };

  const handleDragOver = (e: DragEvent, columnSlug: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverColumn(columnSlug);
  };

  const handleDragLeave = () => {
    setDragOverColumn(null);
  };

  // Handle drag over a specific task card (matches Board.tsx pattern)
  const handleCardDragOver = (e: DragEvent, cardId: string) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';

    // Don't show card drop indicators if we're dragging a column
    if (draggedColumnId) return;

    // Determine if hovering over top or bottom half of the card
    const rect = e.currentTarget.getBoundingClientRect();
    const midpoint = rect.top + rect.height / 2;
    const isTopHalf = e.clientY < midpoint;

    setDragOverCard(cardId);
    setDropPosition(isTopHalf ? 'before' : 'after');
  };

  const handleCardDragLeave = () => {
    setDragOverCard(null);
  };

  const handleDrop = async (e: DragEvent, newStatus: string) => {
    e.preventDefault();

    // Clear drag states immediately to remove blue border
    setDragOverColumn(null);
    setDragOverCard(null);

    if (!draggedTask) {
      resetDragState();
      return;
    }

    // Find the dragged task to get its current status and position
    const draggedTaskData = tasks.find((t: ProjectTask) => t.id === draggedTask);
    if (!draggedTaskData) {
      resetDragState();
      return;
    }

    const oldStatus = draggedTaskData.status;
    const oldPosition = draggedTaskData.position ?? 0;

    const columnTasks = getColumnTasks(newStatus);
    let newPosition: number;

    if (dragOverCard && dragOverCard !== draggedTask) {
      // Dropping relative to a specific card
      const targetCardIndex = columnTasks.findIndex((t: ProjectTask) => t.id === dragOverCard);
      if (targetCardIndex >= 0) {
        if (dropPosition === 'before') {
          newPosition = targetCardIndex;
        } else {
          newPosition = targetCardIndex + 1;
        }
      } else {
        // Card not found, add to end
        newPosition = columnTasks.length;
      }
    } else {
      // Dropped in empty space - add to end
      newPosition = columnTasks.length;
    }

    // Check if position actually changed - skip reorder if same position in same column
    const isSameColumn = oldStatus === newStatus;
    if (isSameColumn) {
      // If dropping before/after self or in same effective position, skip
      const effectivelySamePosition =
        newPosition === oldPosition ||
        newPosition === oldPosition + 1; // Dropping right after self

      if (effectivelySamePosition) {
        resetDragState();
        return;
      }
    }

    await attempt('move the task', () => reorderTask({ taskId: draggedTask, newStatus, newPosition }));

    resetDragState();
  };

  const resetDragState = () => {
    setDraggedTask(null);
    setDragOverColumn(null);
    setDragOverCard(null);
    setDropPosition('before');
  };

  // Column drag handlers
  const handleColumnDragStart = (e: DragEvent, columnId: string) => {
    setDraggedColumnId(columnId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleColumnDragOver = (e: DragEvent, columnId: string) => {
    e.preventDefault();
    if (draggedColumnId && draggedColumnId !== columnId) {
      const sortedCols = [...columns].sort((a, b) => a.position - b.position);
      const draggedIndex = sortedCols.findIndex(c => c.id === draggedColumnId);
      const targetIndex = sortedCols.findIndex(c => c.id === columnId);
      const side = draggedIndex < targetIndex ? 'right' : 'left';
      setDragOverColumnId(columnId);
      setColumnDropSide(side);
    }
  };

  const handleColumnDragLeave = () => {
    setDragOverColumnId(null);
    setColumnDropSide(null);
  };

  const handleColumnDrop = async (e: DragEvent, targetColumnId: string) => {
    e.preventDefault();
    e.stopPropagation();

    if (!draggedColumnId || draggedColumnId === targetColumnId) {
      setDraggedColumnId(null);
      setDragOverColumnId(null);
      setColumnDropSide(null);
      return;
    }

    const sortedCols = [...columns].sort((a, b) => a.position - b.position);
    const draggedIndex = sortedCols.findIndex(c => c.id === draggedColumnId);
    const targetIndex = sortedCols.findIndex(c => c.id === targetColumnId);

    if (draggedIndex === -1 || targetIndex === -1) return;

    const reordered = [...sortedCols];
    const [removed] = reordered.splice(draggedIndex, 1);
    if (removed) {
      reordered.splice(targetIndex, 0, removed);
    }

    await attempt('move the column', () => reorderColumns(reordered.map(c => c.id)));

    setDraggedColumnId(null);
    setDragOverColumnId(null);
    setColumnDropSide(null);
  };

  return { draggedTask, dragOverColumn, dragOverCard, draggedColumnId, dragOverColumnId, columnDropSide, handleDragStart, handleDragOver, handleDragLeave, handleCardDragOver, handleCardDragLeave, handleDrop, handleColumnDragStart, handleColumnDragOver, handleColumnDragLeave, handleColumnDrop };
}
