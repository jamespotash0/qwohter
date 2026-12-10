// The row above the board: search, one Filter menu (assigned to, priority, due date, job), a count and "Clear filters".
import { Flag, Funnel, MagnifyingGlass } from '@phosphor-icons/react';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import type { TaskPriority } from '@/lib/types/projectTasks';
import type { PickerMember } from './AssigneePicker';
import type { BoardProject } from './TaskCard';
import { PRIORITIES, PRIORITY_COLOR } from './taskFields';
import { DUE_LABEL, NO_FILTERS, type DueFilter, type TaskFilters } from './taskFilters';

const control = 'h-9 text-sm bg-[var(--input-bg)] border-[var(--line)]';
const on = 'border-[var(--brand-coral)] text-[var(--brand-coral-ink)]';

interface Props {
  filters: TaskFilters;
  onChange: (next: Partial<TaskFilters>) => void;
  members: PickerMember[];
  currentUserId?: string;
  projects: BoardProject[];
  shown: number;
}

// A sub-menu row: its name, and the current choice in gray when one is set.
const subLabel = (name: string, value: string | false) => (
  <span className="flex-1 flex items-center gap-2 min-w-0">
    {name}
    {value && <span className="ml-auto truncate max-w-[96px] text-xs text-[var(--content-muted-text)]">{value}</span>}
  </span>
);

export function TaskFilterBar({ filters, onChange, members, currentUserId, projects, shown }: Props) {
  const togglePriority = (p: TaskPriority | 'none') =>
    onChange({ priorities: filters.priorities.includes(p) ? filters.priorities.filter((x) => x !== p) : [...filters.priorities, p] });
  const priorityLabel = filters.priorities.map((p) => (p === 'none' ? 'No priority' : p)).join(', ');
  const assigneeName = filters.person === currentUserId
    ? 'Me'
    : members.find((m) => m.user_id === filters.person)?.full_name || members.find((m) => m.user_id === filters.person)?.email || '';
  const jobName = filters.job === 'none'
    ? 'No job'
    : projects.find((p) => p.id === filters.job)?.proposal?.project_name || 'Unnamed job';
  // Everything in the menu; search sits outside it.
  const narrowing = Number(filters.person !== 'all') + Number(filters.priorities.length > 0) + Number(filters.due !== 'any') + Number(filters.job !== 'any');

  return (
    <div className="flex flex-wrap items-center gap-2 mb-4 px-1 pt-1">
      <div className="relative">
        <MagnifyingGlass className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--content-muted-text)]" />
        <Input
          type="search"
          aria-label="Search tasks"
          placeholder="Search title, reference, job"
          value={filters.search}
          onChange={(e) => onChange({ search: e.target.value })}
          className={cn(control, 'w-96 pl-8')}
        />
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className={cn(control, 'px-3 border rounded-md flex items-center gap-1.5', narrowing && on)}>
            <Funnel className="w-4 h-4" />
            Filter{narrowing > 0 && ` (${narrowing})`}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48">
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{subLabel('Assigned to', filters.person !== 'all' && assigneeName)}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
              <DropdownMenuRadioGroup value={filters.person} onValueChange={(person) => onChange({ person })}>
                {currentUserId && <DropdownMenuRadioItem value={currentUserId}>Me</DropdownMenuRadioItem>}
                <DropdownMenuRadioItem value="all">Anyone</DropdownMenuRadioItem>
                {members.filter((m) => m.user_id !== currentUserId).map((m) => (
                  <DropdownMenuRadioItem key={m.user_id} value={m.user_id}>{m.full_name || m.email}</DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{subLabel('Priority', priorityLabel)}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-44">
              {[...PRIORITIES, 'none' as const].map((p) => (
                <DropdownMenuCheckboxItem
                  key={p}
                  checked={filters.priorities.includes(p)}
                  onCheckedChange={() => togglePriority(p)}
                  // Stay open so several priorities can be ticked in one go.
                  onSelect={(e) => e.preventDefault()}
                >
                  <Flag weight={p === 'none' ? 'regular' : 'fill'} className={cn('w-4 h-4 mr-2', p === 'none' ? 'text-[var(--content-muted-text)]' : PRIORITY_COLOR[p])} />
                  {p === 'none' ? 'No priority' : p}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{subLabel('Due date', filters.due !== 'any' && DUE_LABEL[filters.due])}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup value={filters.due} onValueChange={(due) => onChange({ due: due as DueFilter })}>
                {(Object.keys(DUE_LABEL) as DueFilter[]).map((d) => <DropdownMenuRadioItem key={d} value={d}>{DUE_LABEL[d]}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          {projects.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>{subLabel('Job', filters.job !== 'any' && jobName)}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
                <DropdownMenuRadioGroup value={filters.job} onValueChange={(job) => onChange({ job })}>
                  <DropdownMenuRadioItem value="any">Any job</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="none">Not linked to a job</DropdownMenuRadioItem>
                  {projects.map((p) => <DropdownMenuRadioItem key={p.id} value={p.id}>{p.proposal?.project_name || 'Unnamed job'}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <span className="ml-auto text-sm text-[var(--content-muted-text)]">{shown} {shown === 1 ? 'task' : 'tasks'}</span>
      {(narrowing > 0 || !!filters.search.trim()) && (
        <button type="button" onClick={() => onChange({ ...NO_FILTERS, person: 'all' })} className="text-sm font-medium text-[var(--brand-coral-ink)] hover:underline">
          Clear filters
        </button>
      )}
    </div>
  );
}
