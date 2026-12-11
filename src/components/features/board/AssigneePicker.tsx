// Pick any number of teammates for a task; the trigger shows their stacked avatars.
import type { ReactNode } from 'react';
import { Check } from '@phosphor-icons/react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface PickerMember {
  user_id: string;
  full_name?: string | null;
  email?: string | null;
}

export const initials = (name?: string | null) =>
  name ? name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2) : '?';

const memberName = (m?: PickerMember) => m?.full_name || m?.email || 'Unknown';

export function AssigneeAvatars({ ids, members, size = 'h-6 w-6' }: { ids: string[]; members: PickerMember[]; size?: string }) {
  const shown = ids.slice(0, 3);
  return (
    <span className="flex -space-x-1.5" title={ids.map((id) => memberName(members.find((m) => m.user_id === id))).join(', ')}>
      {shown.map((id) => (
        <Avatar key={id} className={cn(size, 'ring-2 ring-[var(--content-card-bg)]')}>
          <AvatarFallback className="bg-[var(--accent-cream)] text-[var(--brand-coral-ink)] text-[10px] font-medium">
            {initials(members.find((m) => m.user_id === id)?.full_name)}
          </AvatarFallback>
        </Avatar>
      ))}
      {ids.length > 3 && (
        <Avatar className={cn(size, 'ring-2 ring-[var(--content-card-bg)]')}>
          <AvatarFallback className="bg-gray-200 text-gray-600 text-[10px]">+{ids.length - 3}</AvatarFallback>
        </Avatar>
      )}
    </span>
  );
}

interface AssigneePickerProps {
  value: string[];
  onChange: (ids: string[]) => void;
  members: PickerMember[];
  /** Trigger content when nobody is assigned. */
  empty: ReactNode;
  triggerClassName?: string;
  align?: 'start' | 'end';
}

export function AssigneePicker({ value, onChange, members, empty, triggerClassName, align = 'end' }: AssigneePickerProps) {
  const hover = value.length ? `Assigned to ${value.map((id) => memberName(members.find((m) => m.user_id === id))).join(', ')}` : 'Assign';
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

  return (
    <Popover>
      <PopoverTrigger asChild onClick={(e) => e.stopPropagation()}>
        <button type="button" aria-label={hover} title={hover} className={triggerClassName}>
          {value.length ? <AssigneeAvatars ids={value} members={members} /> : empty}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-1" align={align} onClick={(e) => e.stopPropagation()}>
        {members.map((m) => {
          const on = value.includes(m.user_id);
          return (
            <button
              key={m.user_id}
              type="button"
              role="menuitemcheckbox"
              aria-checked={on}
              onClick={() => toggle(m.user_id)}
              className="w-full px-2 py-1.5 text-sm rounded-[var(--radius-menu-item)] hover:bg-gray-100 flex items-center gap-2 text-left"
            >
              <Avatar className="h-6 w-6">
                <AvatarFallback className="bg-[var(--accent-cream)] text-[var(--brand-coral-ink)] text-[10px] font-medium">
                  {initials(m.full_name)}
                </AvatarFallback>
              </Avatar>
              <span className="truncate flex-1">{memberName(m)}</span>
              {on && <Check className="w-4 h-4 text-[var(--brand-coral-ink)]" weight="bold" />}
            </button>
          );
        })}
        {value.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="w-full mt-1 px-2 py-1.5 text-sm rounded-[var(--radius-menu-item)] hover:bg-gray-100 text-left text-[var(--content-muted-text)] border-t border-[var(--line)]"
          >
            Unassign
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
