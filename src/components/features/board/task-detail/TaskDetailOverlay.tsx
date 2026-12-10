// Task panel: a right-hand dialog with labelled fields that save as you go, attachments, comments and activity.
import { useState, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import * as Dialog from '@radix-ui/react-dialog';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/components/ui/sonner';
import {
  X, Trash, FolderOpen, CalendarBlank, Clock, Paperclip, ArrowSquareOut, File,
  DownloadSimple, CaretDown, CaretRight,
} from '@phosphor-icons/react';
import { TaskDeleteDialog } from './TaskDeleteDialog';
import { AssigneePicker } from '../AssigneePicker';
import { DueDatePicker, PriorityPicker } from '../taskFields';
import { attempt } from '../failed';
import { TaskComments } from './TaskComments';
import { ReminderPicker } from './ReminderPicker';
import { TaskActivityList } from './TaskActivityList';
import type { ProjectTask, TaskPriority } from '@/lib/types/projectTasks';
import type { TaskBoardColumn } from '@/lib/types/taskBoardColumns';
import type { TaskComment, TaskAttachment, TaskActivity, MentionSuggestion } from '@/lib/types/taskComments';
import { getTaskReminder, scheduleTaskReminder, cancelTaskReminder, type TaskReminder } from '@/services/scheduledNotificationsService';
import { trackEvent } from '@/lib/analytics';

interface ProjectOption {
  id: string;
  proposal_id?: string | null;
  proposal?: { project_name?: string | null; proposal_number?: string | null } | null;
}

interface Member { user_id: string; full_name?: string | null; email?: string; status: string }

interface TaskDetailOverlayProps {
  task: ProjectTask;
  columns: TaskBoardColumn[];
  members: Member[];
  projects: ProjectOption[];
  currentUserId?: string;
  organizationId: string;
  onClose: () => void;
  onUpdate: (taskId: string, updates: Partial<ProjectTask>) => Promise<void>;
  onAssign: (ids: string[]) => void;
  onDelete: (taskId: string) => void;
  onStatusChange: (taskId: string, newStatus: string) => void;
  onLinkProject: (taskId: string, projectId: string | null) => Promise<void>;
  comments?: TaskComment[];
  isLoadingComments?: boolean;
  onAddComment?: (content: string, mentions: string[], parentId?: string) => void;
  onEditComment?: (commentId: string, content: string, mentions: string[]) => void;
  onDeleteComment?: (commentId: string) => void;
  attachments?: TaskAttachment[];
  isLoadingAttachments?: boolean;
  isUploadingAttachment?: boolean;
  onUploadAttachment?: (file: File) => void;
  onDeleteAttachment?: (attachment: TaskAttachment) => void;
  activities?: TaskActivity[];
  isLoadingActivities?: boolean;
}

const ALLOWED_FILE_TYPES = [
  'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  'application/pdf',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
];
const MAX_FILE_SIZE = 10 * 1024 * 1024;

const field = 'h-8 px-2 text-sm rounded-[var(--radius-menu-item)] bg-[var(--accent-cream)] hover:bg-[var(--line)] transition-colors';
const iconButton = 'p-1.5 rounded-[var(--radius-menu-item)] text-[var(--content-muted-text)] hover:bg-[var(--accent-cream)] hover:text-[var(--content-header-text)] transition-colors';
const spinner = 'animate-spin w-4 h-4 border-2 border-coral border-t-transparent rounded-full';

function AttachmentChip({ attachment, onDelete }: { attachment: TaskAttachment; onDelete?: () => void }) {
  const size = attachment.file_size
    ? attachment.file_size < 1024 * 1024
      ? `${Math.round(attachment.file_size / 1024)}KB`
      : `${(attachment.file_size / (1024 * 1024)).toFixed(1)}MB`
    : '';
  return (
    <div className="group flex items-center gap-2 pl-2 pr-1 py-1 rounded-[var(--radius-menu-item)] bg-[var(--accent-cream)] border border-[var(--line)]">
      {attachment.attachment_type === 'image' ? (
        <img src={attachment.file_url} alt="" className="w-6 h-6 rounded object-cover flex-shrink-0" />
      ) : (
        <File className="w-4 h-4 text-[var(--content-muted-text)] flex-shrink-0" />
      )}
      <span className="text-sm text-[var(--content-body-text)] truncate max-w-[160px]">{attachment.file_name}</span>
      <span className="text-xs text-[var(--content-muted-text)]">{size}</span>
      <a href={attachment.file_url} target="_blank" rel="noopener noreferrer" aria-label={`Download ${attachment.file_name}`} className={iconButton}>
        <DownloadSimple className="w-3.5 h-3.5" />
      </a>
      {onDelete && (
        <button type="button" aria-label={`Remove ${attachment.file_name}`} onClick={onDelete} className={iconButton}>
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

// Section header: a toggle and, beside it (never inside it), an optional action.
function Section({ title, count, open, onToggle, action, children }: {
  title: string; count?: number; open: boolean; onToggle: () => void; action?: ReactNode; children: ReactNode;
}) {
  return (
    <section>
      <div className="flex items-center justify-between mb-2">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex items-center gap-1.5 text-sm font-medium text-[var(--content-header-text)]">
          {open ? <CaretDown className="w-3.5 h-3.5" weight="bold" /> : <CaretRight className="w-3.5 h-3.5" weight="bold" />}
          {title}
          {!!count && <span className="text-xs font-normal text-[var(--content-muted-text)] bg-[var(--accent-cream)] px-1.5 py-0.5 rounded-full">{count}</span>}
        </button>
        {open && action}
      </div>
      {open && children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-sm text-[var(--content-muted-text)] self-center">{label}</dt>
      <dd className="flex items-center min-w-0">{children}</dd>
    </>
  );
}

export function TaskDetailOverlay({
  task, columns, members, projects, currentUserId, organizationId,
  onClose, onUpdate, onAssign, onDelete, onStatusChange, onLinkProject,
  comments = [], isLoadingComments = false, onAddComment, onEditComment, onDeleteComment,
  attachments = [], isUploadingAttachment = false, onUploadAttachment, onDeleteAttachment,
  activities = [], isLoadingActivities = false,
}: TaskDetailOverlayProps) {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description || '');
  const [priority, setPriority] = useState<TaskPriority | null>(task.priority);
  const [dueDate, setDueDate] = useState<string | null>(task.due_date);
  const [assignees, setAssignees] = useState<string[]>(task.assignee_ids ?? []);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [open, setOpen] = useState({ attachments: true, comments: true, activity: false });
  const [taskReminder, setTaskReminder] = useState<TaskReminder | null>(null);
  const [isLoadingReminder, setIsLoadingReminder] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    setTitle(task.title);
    setDescription(task.description || '');
    setPriority(task.priority);
    setDueDate(task.due_date);
    setAssignees(task.assignee_ids ?? []);
    setSaveState('idle');
  }, [task.id, task.title, task.description, task.priority, task.due_date, task.assignee_ids]);

  useEffect(() => {
    setIsLoadingReminder(true);
    getTaskReminder(task.id)
      .then(setTaskReminder)
      .catch(() => setTaskReminder(null))
      .finally(() => setIsLoadingReminder(false));
  }, [task.id]);

  const activeMembers = members.filter((m) => m.status === 'Active');
  const mentionSuggestions: MentionSuggestion[] = useMemo(
    () => activeMembers.map((m) => ({ id: m.user_id, display: m.full_name || m.email || 'Unknown', email: m.email })),
    [activeMembers]
  );

  // Every field saves on its own; one quiet indicator in the header says so.
  const save = async (updates: Partial<ProjectTask>, revert: () => void) => {
    setSaveState('saving');
    const ok = await attempt('save the change', () => onUpdate(task.id, updates));
    if (!ok) revert();
    setSaveState(ok ? 'saved' : 'idle');
  };

  const saveTitle = () => {
    setIsEditingTitle(false);
    const next = title.trim();
    if (!next) return setTitle(task.title);
    if (next !== task.title) save({ title: next }, () => setTitle(task.title));
  };

  const saveDescription = async () => {
    const next = description.trim() || null;
    if (next === (task.description || null)) return;
    await save({ description: next }, () => setDescription(task.description || ''));
    trackEvent('task_description_edited');
  };

  // Closing never loses typing: a pending description saves first.
  const close = async () => {
    await saveDescription();
    onClose();
  };

  const addFiles = (files: File[]) => {
    if (!onUploadAttachment) return;
    for (const file of files) {
      if (!ALLOWED_FILE_TYPES.includes(file.type)) toast.error(`${file.name}: that file type isn't supported.`);
      else if (file.size > MAX_FILE_SIZE) toast.error(`${file.name} is over 10MB.`);
      else onUploadAttachment(file);
    }
  };

  const handleReminderChange = async (date: string | null, recurrence: TaskReminder['recurrence']) => {
    if (!currentUserId) return;
    await attempt(date ? 'set the reminder' : 'cancel the reminder', async () => {
      if (date) {
        setTaskReminder(await scheduleTaskReminder({
          taskId: task.id, userId: currentUserId, organizationId, scheduledFor: date, recurrence,
          dueDate: dueDate || undefined, taskTitle: task.title, taskReference: task.reference, priority: task.priority ?? undefined,
        }));
        trackEvent('task_reminder_scheduled', { recurrence });
      } else {
        await cancelTaskReminder(task.id, currentUserId);
        setTaskReminder(null);
        trackEvent('task_reminder_cancelled');
      }
    });
  };

  const linkedProject = task.project_id ? projects.find((p) => p.id === task.project_id) : null;
  const proposalId = linkedProject?.proposal_id || task.project?.proposal_id;

  return (
    <Dialog.Root open onOpenChange={(isOpen) => !isOpen && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[var(--overlay-scrim)] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          ref={contentRef}
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => { e.preventDefault(); contentRef.current?.focus(); }}
          // Esc in a text field belongs to the field (it leaves or reverts it); the next Esc closes the panel.
          onEscapeKeyDown={(e) => {
            const el = document.activeElement;
            if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) e.preventDefault();
          }}
          className={cn(
            'fixed top-0 right-0 z-50 h-full w-[40%] min-w-[440px] max-w-[95vw] flex flex-col outline-none',
            'rounded-l-[var(--radius-overlay)] border-l border-[var(--line)] bg-[var(--content-bg)] shadow-[var(--overlay-shadow)]',
            'data-[state=open]:animate-in data-[state=open]:slide-in-from-right duration-200'
          )}
        >
          <header className="flex-shrink-0 border-b border-[var(--line)] px-6 pt-4 pb-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                {task.reference && <span className="text-sm text-[var(--content-muted-text)]">{task.reference}</span>}
                <span aria-live="polite" className="text-xs text-[var(--content-muted-text)]">
                  {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : ''}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button type="button" className={iconButton} onClick={() => setShowDeleteDialog(true)} aria-label="Delete task" title="Delete task">
                  <Trash className="w-4 h-4" />
                </button>
                <button type="button" className={iconButton} onClick={close} aria-label="Close" title="Close (Esc)">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {isEditingTitle ? (
              <Input
                aria-label="Title"
                placeholder="What needs to happen?"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') saveTitle();
                  if (e.key === 'Escape') { setTitle(task.title); setIsEditingTitle(false); }
                }}
                onBlur={saveTitle}
                className="h-9 -mx-2 px-2 text-lg font-semibold bg-[var(--input-bg)] border-[var(--line)] shadow-none"
                autoFocus
              />
            ) : (
              <Dialog.Title asChild>
                <h2>
                  <button
                    type="button"
                    onClick={() => setIsEditingTitle(true)}
                    className="w-full -mx-2 px-2 py-0.5 text-left text-lg font-semibold leading-8 text-[var(--content-header-text)] rounded-[var(--radius-menu-item)] hover:bg-[var(--accent-cream)] transition-colors"
                  >
                    {task.title}
                  </button>
                </h2>
              </Dialog.Title>
            )}

            <dl className="mt-4 grid grid-cols-[96px_1fr] gap-x-4 gap-y-2">
              <Row label="Status">
                <Select value={task.status} onValueChange={(value) => onStatusChange(task.id, value)}>
                  <SelectTrigger aria-label="Status" className={cn(field, 'border-0 w-auto min-w-[120px] gap-2')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {columns.map((col) => (
                      <SelectItem key={col.id} value={col.slug}>
                        <span className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: col.color }} />
                          {col.name}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Row>
              <Row label="Assignees">
                <AssigneePicker
                  value={assignees}
                  onChange={(ids) => { setAssignees(ids); onAssign(ids); }}
                  members={activeMembers}
                  align="start"
                  triggerClassName={cn(field, 'flex items-center px-1.5')}
                  empty={<span className="px-0.5 text-[var(--content-muted-text)]">Add people</span>}
                />
              </Row>
              <Row label="Priority">
                <PriorityPicker
                  value={priority}
                  showLabel
                  className={field}
                  onChange={(p) => { const was = priority; setPriority(p); save({ priority: p }, () => setPriority(was)); }}
                />
              </Row>
              <Row label="Due">
                <DueDatePicker
                  value={dueDate}
                  className={cn(field, 'font-medium')}
                  empty={<><CalendarBlank className="w-4 h-4 text-[var(--content-muted-text)]" /><span className="text-[var(--content-muted-text)]">No date</span></>}
                  onChange={(d) => {
                    const was = dueDate;
                    setDueDate(d);
                    save({ due_date: d }, () => setDueDate(was));
                    if (d) trackEvent('task_due_date_set');
                  }}
                />
              </Row>
              <Row label="Remind me">
                <ReminderPicker
                  dueDate={dueDate}
                  reminderDate={taskReminder?.scheduledFor ?? null}
                  reminderRecurrence={taskReminder?.recurrence ?? 'Once'}
                  reminderSent={taskReminder?.status === 'Sent'}
                  lastReminderSentAt={taskReminder?.lastSentAt ?? null}
                  disabled={isLoadingReminder}
                  onReminderChange={handleReminderChange}
                />
              </Row>
              <Row label="Job">
                <Select
                  value={task.project_id || 'none'}
                  onValueChange={(value) => {
                    const id = value === 'none' ? null : value;
                    onLinkProject(task.id, id);
                    if (id) trackEvent('task_linked_to_project');
                  }}
                >
                  <SelectTrigger aria-label="Job" className={cn(field, 'border-0 w-auto min-w-[120px] max-w-[240px] gap-2')}>
                    <FolderOpen className="w-4 h-4 text-[var(--brand-coral-ink)] flex-shrink-0" />
                    <SelectValue placeholder="No job" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none"><span className="text-[var(--content-muted-text)]">No job</span></SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.proposal?.project_name || 'Unnamed job'}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {task.project_id && proposalId && (
                  <button type="button" onClick={() => navigate(`/bids/${proposalId}`)} className={cn(iconButton, 'ml-1')} aria-label="Open the bid" title="Open the bid">
                    <ArrowSquareOut className="w-4 h-4" />
                  </button>
                )}
              </Row>
            </dl>
          </header>

          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
            <section
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(Array.from(e.dataTransfer.files)); }}
            >
              <label htmlFor="task-description" className="block mb-2 text-sm font-medium text-[var(--content-header-text)]">Description</label>
              <Textarea
                id="task-description"
                placeholder="e.g. Confirm the stack location with the GC before ordering"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                onBlur={saveDescription}
                onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
                className={cn(
                  'min-h-[120px] resize-y text-sm leading-6 bg-[var(--input-bg)] border-[var(--line)] rounded-[var(--radius-menu-item)]',
                  dragOver && 'border-[var(--brand-coral)] border-dashed'
                )}
              />
              <p className="mt-1 text-xs text-[var(--content-muted-text)]">
                {dragOver ? 'Drop to attach to this task' : 'Saves when you click away. Drop files here to attach them.'}
              </p>
            </section>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }}
              accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"
            />

            <Section
              title="Attachments"
              count={attachments.length}
              open={open.attachments}
              onToggle={() => setOpen((o) => ({ ...o, attachments: !o.attachments }))}
              action={
                <button type="button" onClick={() => fileInputRef.current?.click()} disabled={isUploadingAttachment} className="flex items-center gap-1 text-sm font-medium text-[var(--brand-coral-ink)] hover:underline">
                  <Paperclip className="w-4 h-4" /> Attach
                </button>
              }
            >
              <div className="flex flex-wrap gap-2">
                {attachments.map((a) => (
                  <AttachmentChip key={a.id} attachment={a} onDelete={onDeleteAttachment ? () => onDeleteAttachment(a) : undefined} />
                ))}
                {isUploadingAttachment && (
                  <div className="flex items-center gap-2 px-2 py-1 text-sm text-[var(--content-muted-text)]">
                    <div className={spinner} /> Uploading…
                  </div>
                )}
                {!attachments.length && !isUploadingAttachment && (
                  <p className="text-sm text-[var(--content-muted-text)]">No files yet</p>
                )}
              </div>
            </Section>

            <Section
              title="Comments"
              count={comments.length}
              open={open.comments}
              onToggle={() => setOpen((o) => ({ ...o, comments: !o.comments }))}
            >
              <TaskComments
                comments={comments}
                isLoading={isLoadingComments}
                currentUserId={currentUserId}
                currentUserName={activeMembers.find((m) => m.user_id === currentUserId)?.full_name}
                members={mentionSuggestions}
                onAdd={onAddComment}
                onEdit={onEditComment}
                onDelete={onDeleteComment}
              />
            </Section>

            <Section
              title="Activity"
              count={activities.length}
              open={open.activity}
              onToggle={() => setOpen((o) => ({ ...o, activity: !o.activity }))}
            >
              {isLoadingActivities ? <div className="flex justify-center py-4"><div className={spinner} /></div> : <TaskActivityList activities={activities} columns={columns} />}
            </Section>
          </div>

          <footer className="flex-shrink-0 flex items-center gap-1.5 px-6 py-3 border-t border-[var(--line)] text-xs text-[var(--content-muted-text)]">
            <Clock className="w-3.5 h-3.5" />
            Created {format(new Date(task.created_at), 'MMM d, yyyy')}
            {task.creator && <> by {task.creator.full_name || task.creator.email}</>}
          </footer>

          <TaskDeleteDialog
            open={showDeleteDialog}
            onOpenChange={setShowDeleteDialog}
            onConfirm={() => {
              onDelete(task.id);
              setShowDeleteDialog(false);
              onClose();
            }}
            taskTitle={task.title}
            taskReference={task.reference ?? undefined}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
