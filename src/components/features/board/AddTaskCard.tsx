// Quick add at the bottom of a board column: title, description with @mentions, due date, assignees, priority.
import { useState } from 'react';
import { CalendarBlank, User, X } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { TaskPriority } from '@/lib/types/projectTasks';
import { AssigneePicker, type PickerMember } from './AssigneePicker';
import { MentionInput } from './task-detail/MentionInput';
import { DueDatePicker, PriorityPicker } from './taskFields';

export interface NewTask {
  title: string;
  description?: string;
  due_date?: string;
  assignee_ids: string[];
  priority: TaskPriority | null;
}

const iconButton = 'p-1.5 rounded-[var(--radius-menu-item)] hover:bg-[var(--accent-cream)] text-[var(--content-muted-text)]';

export function AddTaskCard({ members, onCreate, onCancel, isPending }: {
  members: PickerMember[];
  onCreate: (task: NewTask, mentions: string[]) => Promise<void>;
  onCancel: () => void;
  isPending: boolean;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [mentions, setMentions] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [priority, setPriority] = useState<TaskPriority | null>('Medium');

  const create = async () => {
    if (!title.trim() || isPending) return;
    await onCreate({
      title: title.trim(),
      description: description.trim() || undefined,
      due_date: dueDate ?? undefined,
      assignee_ids: assignees,
      priority,
    }, mentions);
  };

  return (
    <div className="rounded-lg border border-[var(--brand-coral)] bg-[var(--content-card-bg)] p-2 shadow-sm">
      <Input
        autoFocus
        placeholder="What needs to be done?"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') create();
          if (e.key === 'Escape') onCancel();
        }}
        className="h-8 border-0 bg-transparent shadow-none focus-visible:ring-0 px-1 text-sm font-medium"
      />
      {/* @ notifies a teammate with a link to the task. Cmd/Ctrl+Enter creates it. */}
      <MentionInput
        value={description}
        onChange={(v, ids) => { setDescription(v); setMentions(ids); }}
        onSubmit={create}
        members={members.map((m) => ({ id: m.user_id, display: m.full_name || m.email || 'Unknown' }))}
        placeholder="Description, @ to notify someone"
        minRows={1}
        maxRows={6}
        className="border-0 bg-transparent px-1 py-1 text-sm leading-6 focus:bg-transparent focus:ring-0"
      />
      <div className="mt-2 flex items-center justify-between">
        <div className="flex items-center gap-1">
          <Button size="sm" className="h-8" onClick={create} disabled={!title.trim() || isPending}>
            {isPending ? 'Adding…' : 'Create'}
          </Button>
          <DueDatePicker
            value={dueDate}
            onChange={setDueDate}
            className={dueDate ? 'h-8 px-2 text-xs font-medium rounded-[var(--radius-menu-item)]' : iconButton}
            empty={<CalendarBlank className="w-4 h-4" />}
          />
          <AssigneePicker
            value={assignees}
            onChange={setAssignees}
            members={members}
            align="start"
            triggerClassName={assignees.length ? 'px-1 rounded-full' : iconButton}
            empty={<User className="w-4 h-4" />}
          />
          <PriorityPicker value={priority} onChange={setPriority} className={iconButton} />
        </div>
        <button type="button" aria-label="Cancel" onClick={onCancel} className={iconButton}>
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
