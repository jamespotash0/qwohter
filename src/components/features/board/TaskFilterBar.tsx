// The row above the board: search, one Filter menu (assigned to, priority, due date, project, "Clear filters").
import { Flag, Funnel, MagnifyingGlass } from '@phosphor-icons/react';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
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
  /** The project board passes no members, which hides "Assigned to". */
  placeholder?: string;
}

// A sub-menu row: its name, and the current choice in gray when one is set.
const subLabel = (name: string, value: string | false | undefined) => (
  <span className="flex-1 flex items-center gap-2 min-w-0">
    {name}
    {value && <span className="ml-auto truncate max-w-[96px] text-xs text-[var(--content-muted-text)]">{value}</span>}
  </span>
);

// Ticks an item on or off in one of the filter lists.
const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
// The sub-menu's gray summary: the one choice, or how many.
const summary = (names: string[]) => names.length === 1 ? names[0] : names.length > 1 && `${names.length} selected`;

export function TaskFilterBar({ filters, onChange, members, currentUserId, projects, placeholder = 'Search title, reference, project' }: Props) {
  const memberName = (id: string) => {
    if (id === currentUserId) return 'Me';
    const m = members.find((x) => x.user_id === id);
    return m?.full_name || m?.email || 'Someone';
  };
  const projectLabel = (id: string) =>
    id === 'none' ? 'Not linked to a project' : projects.find((p) => p.id === id)?.proposal?.project_name || 'Unnamed project';
  const people = [
    ...(currentUserId ? [currentUserId] : []),
    ...members.filter((m) => m.user_id !== currentUserId).map((m) => m.user_id),
  ];
  const narrowing = filters.people.length + filters.priorities.length + filters.due.length + filters.projects.length;

  // A checkbox row that leaves the menu open, so several can be ticked in one go.
  const item = <K extends 'people' | 'priorities' | 'due' | 'projects'>(key: K, value: TaskFilters[K][number], label: React.ReactNode) => (
    <DropdownMenuCheckboxItem
      key={String(value)}
      checked={(filters[key] as unknown[]).includes(value)}
      onCheckedChange={() => onChange({ [key]: toggle(filters[key] as unknown[], value) } as Partial<TaskFilters>)}
      onSelect={(e) => e.preventDefault()}
    >
      {label}
    </DropdownMenuCheckboxItem>
  );

  return (
    <div className="flex flex-wrap items-center gap-2 mb-4 px-1 pt-1">
      <div className="relative">
        <MagnifyingGlass className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--content-muted-text)]" />
        <Input
          type="search"
          aria-label={placeholder}
          placeholder={placeholder}
          value={filters.search}
          onChange={(e) => onChange({ search: e.target.value })}
          className={cn(control, 'w-96 pl-8')}
        />
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className={cn(control, 'px-3 border rounded-md flex items-center gap-1.5', narrowing > 0 && on)}>
            <Funnel className="w-4 h-4" />
            Filter
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52">
          {people.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>{subLabel('Assigned to', summary(filters.people.map(memberName)))}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
                {people.map((id) => item('people', id, memberName(id)))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}

          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{subLabel('Priority', summary(filters.priorities.map((p) => (p === 'none' ? 'No priority' : p))))}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-44">
              {[...PRIORITIES, 'none' as const].map((p) => item('priorities', p, <>
                <Flag weight={p === 'none' ? 'regular' : 'fill'} className={cn('w-4 h-4 mr-2', p === 'none' ? 'text-[var(--content-muted-text)]' : PRIORITY_COLOR[p])} />
                {p === 'none' ? 'No priority' : p}
              </>))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{subLabel('Due date', summary(filters.due.map((d) => DUE_LABEL[d])))}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {(Object.keys(DUE_LABEL) as DueFilter[]).map((d) => item('due', d, DUE_LABEL[d]))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          {projects.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>{subLabel('Project', summary(filters.projects.map(projectLabel)))}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
                {['none', ...projects.map((p) => p.id)].map((id) => item('projects', id, projectLabel(id)))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {narrowing > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onChange({ ...NO_FILTERS, search: filters.search })} className="text-[var(--brand-coral-ink)]">
                Clear filters
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
