// The task's history in plain words: column names rather than slugs, dates rather than codes.
import { format } from 'date-fns';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { parseLocalDate } from '@/lib/utils';
import type { TaskActivity } from '@/lib/types/taskComments';
import type { TaskBoardColumn } from '@/lib/types/taskBoardColumns';
import { initials } from '../AssigneePicker';

function describe(a: TaskActivity, columnName: (slug: string) => string): string {
  const m = a.metadata ?? {};
  switch (a.activity_type) {
    case 'created': return 'created this task';
    case 'status_changed': return m.from_status && m.to_status ? `moved it from ${columnName(m.from_status)} to ${columnName(m.to_status)}` : 'moved it';
    case 'assigned': return m.assigned_to_name ? `assigned ${m.assigned_to_name}` : 'changed the assignees';
    case 'unassigned': return 'removed the assignees';
    case 'priority_changed': return m.to_priority ? `set priority to ${m.to_priority}` : 'changed the priority';
    case 'due_date_changed': return m.to_due_date ? `set the due date to ${format(parseLocalDate(m.to_due_date), 'MMM d')}` : 'removed the due date';
    case 'attachment_added': return m.file_name ? `attached ${m.file_name}` : 'attached a file';
    case 'attachment_removed': return m.file_name ? `removed ${m.file_name}` : 'removed a file';
    case 'comment_added': return 'commented';
    default: return a.activity_type.replace(/_/g, ' ');
  }
}

export function TaskActivityList({ activities, columns }: { activities: TaskActivity[]; columns: TaskBoardColumn[] }) {
  const columnName = (slug: string) => columns.find((c) => c.slug === slug)?.name ?? slug;
  if (activities.length === 0) return <p className="py-2 text-sm text-[var(--content-muted-text)]">No activity yet</p>;
  return (
    <ul className="space-y-2">
      {activities.map((a) => (
        <li key={a.id} className="flex items-start gap-2 text-sm text-[var(--content-muted-text)]">
          <Avatar className="h-6 w-6 flex-shrink-0">
            <AvatarFallback className="bg-[var(--accent-cream)] text-[var(--brand-coral-ink)] text-[10px] font-medium">
              {initials(a.user?.full_name)}
            </AvatarFallback>
          </Avatar>
          <p className="min-w-0 pt-0.5">
            <span className="font-medium text-[var(--content-header-text)]">{a.user?.full_name || 'Someone'}</span>{' '}
            {describe(a, columnName)}
            <span className="ml-1 text-xs">· {format(new Date(a.created_at), 'MMM d, h:mm a')}</span>
          </p>
        </li>
      ))}
    </ul>
  );
}
