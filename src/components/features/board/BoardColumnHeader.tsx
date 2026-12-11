// A board column's header: collapse, colour, drag handle, name (renameable), count and menu.
import { useState, type DragEvent } from 'react';
import { CaretDown, CaretRight, Check, DotsSixVertical, DotsThreeVertical, PencilSimple, Trash, X } from '@phosphor-icons/react';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { COLUMN_COLORS } from '@/lib/types/taskBoardColumns';

const iconButton = 'p-1 rounded-[var(--radius-menu-item)] hover:bg-gray-100 text-[var(--content-muted-text)] flex-shrink-0 transition-colors';
const count = 'text-xs px-1.5 py-0.5 rounded-full bg-gray-200 text-gray-600 flex-shrink-0';

interface Props {
  /** Any board's column: tasks and projects keep theirs in separate tables. */
  column: { name: string; color: string | null; is_default?: boolean | null };
  taskCount: number;
  collapsed: boolean;
  onToggle: () => void;
  onRename: (name: string) => Promise<boolean>;
  onColor: (color: string) => void;
  onDelete: () => void;
  onDragStart: (e: DragEvent) => void;
}

export function BoardColumnHeader({ column, taskCount, collapsed, onToggle, onRename, onColor, onDelete, onDragStart }: Props) {
  const [name, setName] = useState<string | null>(null);

  const save = async () => {
    if (!name?.trim()) return;
    if (await onRename(name.trim())) setName(null);
  };

  if (collapsed) {
    return (
      <div className="flex flex-col items-center gap-3 py-4">
        <button type="button" onClick={onToggle} aria-label={`Expand ${column.name}`} className={iconButton}>
          <CaretRight className="w-4 h-4" />
        </button>
        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: column.color ?? undefined }} />
        <button
          type="button"
          onClick={onToggle}
          className="text-sm font-medium text-[var(--content-header-text)] whitespace-nowrap"
          style={{ writingMode: 'vertical-rl' }}
        >
          {column.name}
        </button>
        <span className={count}>{taskCount}</span>
      </div>
    );
  }

  return (
    <div className="px-2 py-2 flex items-center gap-2 min-w-0">
      <button type="button" onClick={onToggle} aria-label={`Collapse ${column.name}`} className={iconButton}>
        <CaretDown className="w-4 h-4" />
      </button>

      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="Column colour"
            className="w-4 h-4 rounded-full flex-shrink-0 hover:ring-2 ring-offset-1 ring-[var(--content-muted-text)] transition-all"
            style={{ backgroundColor: column.color ?? undefined }}
          />
        </PopoverTrigger>
        <PopoverContent className="w-auto p-3" align="start">
          <div className="grid grid-cols-5 gap-2">
            {COLUMN_COLORS.map((c) => (
              <PopoverClose asChild key={c.value}>
              <button
                type="button"
                onClick={() => onColor(c.value)}
                className="w-8 h-8 rounded-full hover:scale-110 transition-transform flex items-center justify-center"
                style={{ backgroundColor: c.value }}
                title={c.label}
                aria-label={c.label}
              >
                {column.color === c.value && <Check className="w-4 h-4 text-white" />}
              </button>
              </PopoverClose>
            ))}
          </div>
        </PopoverContent>
      </Popover>

      <div
        draggable
        onDragStart={(e) => { e.stopPropagation(); onDragStart(e); }}
        className={`${iconButton} cursor-grab active:cursor-grabbing`}
        title="Drag to reorder column"
      >
        <DotsSixVertical className="w-4 h-4" />
      </div>

      {name !== null ? (
        <div className="flex items-center gap-1 flex-1 min-w-0">
          <Input
            aria-label="Column name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save();
              if (e.key === 'Escape') setName(null);
            }}
            className="h-7 text-sm font-medium"
            autoFocus
          />
          <button type="button" aria-label="Save name" onClick={save} className={iconButton}><Check className="w-4 h-4" /></button>
          <button type="button" aria-label="Cancel" onClick={() => setName(null)} className={iconButton}><X className="w-4 h-4" /></button>
        </div>
      ) : (
        <>
          <h3 className="text-sm font-medium text-[var(--content-header-text)] truncate">{column.name}</h3>
          <span className={count}>{taskCount}</span>
        </>
      )}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label="Column actions" className={`${iconButton} ml-auto`}>
            <DotsThreeVertical className="w-4 h-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => setName(column.name)} className="flex items-center gap-2">
            <PencilSimple className="w-4 h-4" />
            Rename
          </DropdownMenuItem>
          {!column.is_default && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onDelete} className="flex items-center gap-2 text-[var(--status-lost-text)] focus:text-[var(--status-lost-text)]">
                <Trash className="w-4 h-4" />
                Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
