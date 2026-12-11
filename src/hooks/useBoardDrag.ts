// Drag and drop on a board (tasks or projects): cards between and within columns, and columns among themselves.
import { useState, type DragEvent } from 'react';
import { attempt } from '@/components/features/board/failed';

interface Options<I extends { id: string }> {
  items: I[];
  /** Columns with their sort order; the board's own column key is the drop target. */
  columns: { id: string; order: number }[];
  /** Which column key an item is in, and its position there. */
  itemColumn: (item: I) => string;
  itemPosition: (item: I) => number;
  /** Every item in a column, filters ignored, so positions stay right while filtered. */
  columnItems: (column: string) => I[];
  /** newPosition is an index into columnItems(newColumn), the dragged item included. */
  moveItem: (input: { itemId: string; newColumn: string; newPosition: number }) => Promise<unknown>;
  reorderColumns: (ids: string[]) => Promise<unknown>;
  /** "move the task" / "move the project", for the failure message. */
  noun: string;
}

export function useBoardDrag<I extends { id: string }>({ items, columns, itemColumn, itemPosition, columnItems: getColumnItems, moveItem, reorderColumns, noun }: Options<I>) {
  const [draggedItem, setDraggedItem] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [dragOverCard, setDragOverCard] = useState<string | null>(null);
  const [dropPosition, setDropPosition] = useState<'before' | 'after'>('before');

  // Drag state for columns
  const [draggedColumnId, setDraggedColumnId] = useState<string | null>(null);
  const [dragOverColumnId, setDragOverColumnId] = useState<string | null>(null);
  const [columnDropSide, setColumnDropSide] = useState<'left' | 'right' | null>(null);

  const handleDragStart = (e: DragEvent, itemId: string) => {
    e.dataTransfer.effectAllowed = 'move';
    setDraggedItem(itemId);
  };

  const handleDragOver = (e: DragEvent, column: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (!draggedColumnId) setDragOverColumn(column);
  };

  const handleDragLeave = () => {
    setDragOverColumn(null);
  };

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

  const handleDrop = async (e: DragEvent, newColumn: string) => {
    e.preventDefault();

    // Clear drag states immediately to remove blue border
    setDragOverColumn(null);
    setDragOverCard(null);

    const dragged = items.find((i) => i.id === draggedItem);
    if (!draggedItem || !dragged) {
      resetDragState();
      return;
    }

    const oldColumn = itemColumn(dragged);
    const oldPosition = itemPosition(dragged);

    const columnTasks = getColumnItems(newColumn);
    let newPosition: number;

    if (dragOverCard && dragOverCard !== draggedItem) {
      // Dropping relative to a specific card
      const targetCardIndex = columnTasks.findIndex((t) => t.id === dragOverCard);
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
    const isSameColumn = oldColumn === newColumn;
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

    await attempt(noun, () => moveItem({ itemId: draggedItem, newColumn, newPosition }));

    resetDragState();
  };

  const resetDragState = () => {
    setDraggedItem(null);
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
      const sortedCols = [...columns].sort((a, b) => a.order - b.order);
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

    const sortedCols = [...columns].sort((a, b) => a.order - b.order);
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

  return { draggedItem, dragOverColumn, dragOverCard, draggedColumnId, dragOverColumnId, columnDropSide, handleDragStart, handleDragOver, handleDragLeave, handleCardDragOver, handleCardDragLeave, handleDrop, handleColumnDragStart, handleColumnDragOver, handleColumnDragLeave, handleColumnDrop };
}
