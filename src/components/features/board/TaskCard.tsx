// One task on the board: title and job, then reference, priority, due date, description and reminder icons, and assignees.
import type { DragEvent } from 'react';
import { BellSimple, CalendarBlank, DotsThreeVertical, FolderOpen, TextAlignLeft, Trash, User } from '@phosphor-icons/react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { ProjectTask, TaskPriority } from '@/lib/types/projectTasks';
import type { TaskReminder } from '@/services/scheduledNotificationsService';
import { AssigneePicker, type PickerMember } from './AssigneePicker';
import { DueDatePicker, PriorityPicker } from './taskFields';

export interface BoardProject {
  id: string;
  proposal?: { project_name?: string | null } | null;
}

// Hover-only controls still show for keyboard users.
export const REVEAL = 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity';
const iconButton = 'p-1 rounded-[var(--radius-menu-item)] hover:bg-gray-100 text-[var(--content-muted-text)]';

function reminderText(r: TaskReminder) {
  const d = new Date(r.scheduledFor);
  const when = `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
  if (r.status === 'Sent') return `Reminder sent ${when}`;
  return r.recurrence === 'Daily' ? `Daily reminder from ${when}` : `Reminder ${when}`;
}

interface TaskCardProps {
  task: ProjectTask;
  members: PickerMember[];
  projects: BoardProject[];
  reminder?: TaskReminder;
  isDragged: boolean;
  onOpen: () => void;
  onDelete: () => void;
  onPriority: (p: TaskPriority | null) => void;
  onDueDate: (date: string | null) => void;
  onAssign: (ids: string[]) => void;
  onLinkProject: (projectId: string | null) => void;
  onDragStart: (e: DragEvent) => void;
  onDragOver: (e: DragEvent) => void;
  onDragLeave: () => void;
}

export function TaskCard({
  task, members, projects, reminder, isDragged,
  onOpen, onDelete, onPriority, onDueDate, onAssign, onLinkProject, onDragStart, onDragOver, onDragLeave,
}: TaskCardProps) {
  const projectName = task.project_id ? task.project?.proposal?.project_name || 'Linked job' : null;
  const assignees = task.assignee_ids ?? [];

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
      <div className="absolute top-2 right-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="Task actions" onClick={(e) => e.stopPropagation()} className={cn(iconButton, REVEAL)}>
              <DotsThreeVertical className="w-4 h-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onClick={onDelete} className="flex items-center gap-2 text-[var(--status-lost-text)] focus:text-[var(--status-lost-text)]">
              <Trash className="w-4 h-4" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <h4 className="pr-8 text-sm font-medium text-[var(--content-header-text)] line-clamp-2">{task.title}</h4>

      {projectName && (
        <JobLink task={task} projects={projects} projectName={projectName} onLinkProject={onLinkProject} />
      )}

      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {task.reference && <span className="text-xs text-[var(--content-muted-text)]">{task.reference}</span>}
          <PriorityPicker value={task.priority} onChange={onPriority} className={task.priority ? iconButton : cn(iconButton, REVEAL)} />
          <DueDatePicker
            value={task.due_date}
            onChange={onDueDate}
            className={task.due_date ? 'h-6 px-1.5 text-xs font-medium rounded-[var(--radius-menu-item)]' : cn(iconButton, REVEAL)}
            empty={<CalendarBlank className="w-4 h-4" />}
          />
          {/* Like Trello: a hint that there's more inside, keeping cards short. */}
          {task.description && (
            <span title="Has a description" aria-label="Has a description" className="p-1 text-[var(--content-muted-text)]">
              <TextAlignLeft className="w-4 h-4" />
            </span>
          )}
          {reminder && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild onClick={(e) => e.stopPropagation()}>
                  <span tabIndex={0} aria-label={reminderText(reminder)} className="p-1 text-[var(--content-muted-text)]">
                    <BellSimple className="w-4 h-4" weight={reminder.status === 'Sent' ? 'regular' : 'fill'} />
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">{reminderText(reminder)}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
          {projects.length > 0 && !projectName && (
            <JobLink task={task} projects={projects} projectName={null} onLinkProject={onLinkProject} />
          )}
        </div>

        <AssigneePicker
          value={assignees}
          onChange={onAssign}
          members={members}
          triggerClassName={assignees.length ? 'rounded-full' : cn(iconButton, REVEAL)}
          empty={<User className="w-4 h-4" />}
        />
      </div>
    </div>
  );
}

// Linked: the job's name under the title. Unlinked: a folder icon in the bottom row on hover.
function JobLink({ task, projects, projectName, onLinkProject }: {
  task: ProjectTask;
  projects: BoardProject[];
  projectName: string | null;
  onLinkProject: (projectId: string | null) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild onClick={(e) => e.stopPropagation()}>
        {projectName ? (
          <button type="button" className="mt-1 flex max-w-full items-center gap-1 text-xs font-medium text-[var(--brand-coral-ink)] hover:underline">
            <FolderOpen className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="truncate">{projectName}</span>
          </button>
        ) : (
          <button type="button" aria-label="Link to a job" title="Link to a job" className={cn(iconButton, REVEAL)}>
            <FolderOpen className="w-4 h-4" />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-60 p-1" align="start" onClick={(e) => e.stopPropagation()}>
        <p className="px-2 py-1.5 text-xs text-[var(--content-muted-text)]">Link to a job</p>
        {projects.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onLinkProject(p.id)}
            className={cn(
              'w-full text-left px-2 py-1.5 text-sm rounded-[var(--radius-menu-item)] hover:bg-gray-100 truncate',
              task.project_id === p.id && 'bg-gray-100 font-medium'
            )}
          >
            {p.proposal?.project_name || 'Unnamed job'}
          </button>
        ))}
        {task.project_id && (
          <button type="button" onClick={() => onLinkProject(null)} className="w-full text-left px-2 py-1.5 text-sm rounded-[var(--radius-menu-item)] hover:bg-gray-100 text-[var(--content-muted-text)]">
            Unlink
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
