// One project on the board, built like TaskCard: job and client, then proposal number, priority and due date.
import type { DragEvent } from 'react';
import { CalendarBlank } from '@phosphor-icons/react';
import { cn } from '@/lib/utils';
import type { Project, ProjectPriority } from '@/services/boardService';
import { DueDatePicker, PriorityPicker } from './taskFields';
import { REVEAL, cardDateClass, iconButton } from './TaskCard';

interface ProjectCardProps {
  project: Project;
  isDragged: boolean;
  onOpen: () => void;
  onPriority: (p: ProjectPriority | null) => void;
  onDueDate: (date: string | null) => void;
  onDragStart: (e: DragEvent) => void;
  onDragOver: (e: DragEvent) => void;
  onDragLeave: () => void;
}

export function ProjectCard({ project, isDragged, onOpen, onPriority, onDueDate, onDragStart, onDragOver, onDragLeave }: ProjectCardProps) {
  const p = project.proposal;
  const client = [p?.client_name, p?.client_company].filter(Boolean).join(' · ');

  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onOpen();
        }
      }}
      className={cn(
        'group relative rounded-lg border border-[var(--line)] bg-[var(--content-card-bg)] p-3 cursor-pointer transition-shadow',
        'hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        isDragged && 'opacity-50 scale-95'
      )}
    >
      <h4 className="text-sm font-medium text-[var(--content-header-text)] line-clamp-2">{p?.project_name || 'Untitled project'}</h4>
      {client && <p className="mt-1 truncate text-xs text-[var(--content-muted-text)]">{client}</p>}

      <div className="mt-3 flex items-center gap-2 min-w-0">
        {p?.proposal_number && <span className="text-xs text-[var(--content-muted-text)]">{p.proposal_number}</span>}
        <PriorityPicker value={project.priority as ProjectPriority | null} onChange={onPriority} className={project.priority ? iconButton : cn(iconButton, REVEAL)} />
        <DueDatePicker
          value={project.completion_date}
          onChange={onDueDate}
          className={cardDateClass(project.completion_date)}
          empty={<CalendarBlank className="w-4 h-4" />}
        />
      </div>
    </div>
  );
}
