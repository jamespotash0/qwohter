// The row above the board: search, whose tasks, priority, due date, job, a count and "Clear filters".
import { Check, Flag, MagnifyingGlass } from '@phosphor-icons/react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { TaskPriority } from '@/lib/types/projectTasks';
import type { PickerMember } from './AssigneePicker';
import type { BoardProject } from './TaskCard';
import { PRIORITIES, PRIORITY_COLOR } from './taskFields';
import { activeFilterCount, DUE_LABEL, NO_FILTERS, type DueFilter, type TaskFilters } from './taskFilters';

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

export function TaskFilterBar({ filters, onChange, members, currentUserId, projects, shown }: Props) {
  const togglePriority = (p: TaskPriority | 'none') =>
    onChange({ priorities: filters.priorities.includes(p) ? filters.priorities.filter((x) => x !== p) : [...filters.priorities, p] });
  const priorityLabel = filters.priorities.length === 0
    ? 'Priority'
    : filters.priorities.map((p) => (p === 'none' ? 'No priority' : p)).join(', ');

  return (
    <div className="flex flex-wrap items-center gap-2 mb-4">
      <div className="relative">
        <MagnifyingGlass className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--content-muted-text)]" />
        <Input
          type="search"
          aria-label="Search tasks"
          placeholder="Search title, reference, job"
          value={filters.search}
          onChange={(e) => onChange({ search: e.target.value })}
          className={cn(control, 'w-64 pl-8')}
        />
      </div>

      <Select value={filters.person} onValueChange={(person) => onChange({ person })}>
        <SelectTrigger aria-label="Whose tasks" className={cn(control, 'w-44')}><SelectValue /></SelectTrigger>
        <SelectContent>
          {currentUserId && <SelectItem value={currentUserId}>My tasks</SelectItem>}
          <SelectItem value="all">Everyone's tasks</SelectItem>
          {members.filter((m) => m.user_id !== currentUserId).map((m) => (
            <SelectItem key={m.user_id} value={m.user_id}>{m.full_name || m.email}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className={cn(control, 'px-3 border rounded-md flex items-center gap-1.5 max-w-[200px]', filters.priorities.length && on)}>
            <Flag className="w-4 h-4 flex-shrink-0" />
            <span className="truncate">{priorityLabel}</span>
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-44 p-1" align="start">
          {[...PRIORITIES, 'none' as const].map((p) => (
            <button
              key={p}
              type="button"
              role="menuitemcheckbox"
              aria-checked={filters.priorities.includes(p)}
              onClick={() => togglePriority(p)}
              className="w-full px-2 py-1.5 text-sm rounded-[var(--radius-menu-item)] hover:bg-gray-100 flex items-center gap-2 text-left"
            >
              <Flag weight={p === 'none' ? 'regular' : 'fill'} className={cn('w-4 h-4', p === 'none' ? 'text-[var(--content-muted-text)]' : PRIORITY_COLOR[p])} />
              <span className="flex-1">{p === 'none' ? 'No priority' : p}</span>
              {filters.priorities.includes(p) && <Check className="w-4 h-4 text-[var(--brand-coral-ink)]" weight="bold" />}
            </button>
          ))}
        </PopoverContent>
      </Popover>

      <Select value={filters.due} onValueChange={(due) => onChange({ due: due as DueFilter })}>
        <SelectTrigger aria-label="Due date" className={cn(control, 'w-48', filters.due !== 'any' && on)}><SelectValue /></SelectTrigger>
        <SelectContent>
          {(Object.keys(DUE_LABEL) as DueFilter[]).map((d) => <SelectItem key={d} value={d}>{DUE_LABEL[d]}</SelectItem>)}
        </SelectContent>
      </Select>

      {projects.length > 0 && (
        <Select value={filters.job} onValueChange={(job) => onChange({ job })}>
          <SelectTrigger aria-label="Job" className={cn(control, 'w-48', filters.job !== 'any' && on)}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="any">Any job</SelectItem>
            <SelectItem value="none">Not linked to a job</SelectItem>
            {projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.proposal?.project_name || 'Unnamed job'}</SelectItem>)}
          </SelectContent>
        </Select>
      )}

      <span className="ml-auto text-sm text-[var(--content-muted-text)]">{shown} {shown === 1 ? 'task' : 'tasks'}</span>
      {activeFilterCount(filters) > 0 && (
        <button type="button" onClick={() => onChange(NO_FILTERS)} className="text-sm font-medium text-[var(--brand-coral-ink)] hover:underline">
          Clear filters
        </button>
      )}
    </div>
  );
}
