// The project window's comments: a collapsible section in the side column, styled like the task panel's.
import { useState } from 'react';
import { CaretDown, CaretRight, PaperPlaneTilt, PushPin, PushPinSlash, Trash } from '@phosphor-icons/react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { useUser } from '@/auth';
import { cn } from '@/lib/utils';
import { InlineError } from '@/components/common/InlineError';
import { useOrganizationMembers } from '@/hooks/queries/useOrganization';
import { useProjectActivity, useCreateProjectNote, useSetNotePinned, useDeleteProjectNote } from '@/hooks/queries/useProjectHub';
import { initials } from './AssigneePicker';
import { MentionInput } from './task-detail/MentionInput';

const avatar = 'bg-[var(--accent-cream)] text-[var(--brand-coral-ink)] text-[10px] font-medium';
const iconButton = 'flex h-6 w-6 items-center justify-center rounded-[var(--radius-menu-item)] text-[var(--content-muted-text)] hover:bg-[var(--accent-cream)] hover:text-[var(--content-header-text)]';

function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 10080) return `${Math.floor(minutes / 1440)}d`;
  return new Date(iso).toLocaleDateString();
}

export function ProjectComments({ organizationId, projectId }: { organizationId: string; projectId: string }) {
  const user = useUser();
  const { data: activity = [] } = useProjectActivity(projectId);
  const { data: members = [] } = useOrganizationMembers(organizationId);
  const createNote = useCreateProjectNote();
  const setPinned = useSetNotePinned();
  const deleteNote = useDeleteProjectNote();
  const [open, setOpen] = useState(true);
  const [body, setBody] = useState('');

  // The feed returns pinned notes first.
  const notes = activity.filter((a) => a.kind === 'note');
  const nameOf = (id: string | null) => members.find((m) => m.user_id === id)?.full_name ?? 'Someone';

  const post = async () => {
    if (!body.trim() || createNote.isPending) return;
    try {
      await createNote.mutateAsync({ organization_id: organizationId, project_id: projectId, body: body.trim(), is_pinned: false });
      setBody('');
    } catch {
      // Shown inline from createNote.error.
    }
  };

  const Caret = open ? CaretDown : CaretRight;
  return (
    <section>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex items-center gap-1.5 text-sm font-medium text-[var(--content-header-text)]"
      >
        <Caret className="h-3.5 w-3.5 text-[var(--content-muted-text)]" />
        Comments
        {notes.length > 0 && <span className="text-[var(--content-muted-text)]">{notes.length}</span>}
      </button>

      {open && (
        <div className="mt-3">
          <div className="mb-4 flex gap-2">
            <Avatar className="mt-1.5 h-6 w-6 flex-shrink-0">
              <AvatarFallback className={avatar}>{initials(nameOf(user?.id ?? null))}</AvatarFallback>
            </Avatar>
            <div className="relative flex-1">
              <MentionInput
                value={body}
                onChange={(v) => { setBody(v); if (createNote.error) createNote.reset(); }}
                members={[]}
                placeholder="Comment. ⌘↵ to send"
                minRows={1}
                onSubmit={post}
                className="pr-11 text-sm"
              />
              {body.trim() && (
                <button
                  type="button"
                  onClick={post}
                  aria-label="Send comment"
                  className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-[var(--radius-menu-item)] bg-gray-100 text-[var(--content-header-text)] transition-colors hover:bg-gray-200"
                >
                  <PaperPlaneTilt className="h-4 w-4" />
                </button>
              )}
              <InlineError message={createNote.error?.message} className="mt-1" />
            </div>
          </div>

          <ol className="space-y-4">
            {notes.map((n) => {
              const pinned = n.is_pinned === true;
              const id = n.reference_id as string;
              return (
                <li key={id} className="group flex gap-2">
                  <Avatar className="h-6 w-6 flex-shrink-0">
                    <AvatarFallback className={avatar}>{initials(nameOf(n.actor_id))}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-[var(--content-header-text)]">{nameOf(n.actor_id)}</span>
                      <span className="text-xs text-[var(--content-muted-text)]">{timeAgo(n.occurred_at)}</span>
                      {pinned && <PushPin weight="fill" className="h-3.5 w-3.5 text-amber-600" aria-label="Pinned" />}
                      <span className="ml-auto flex gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                        <button type="button" className={iconButton} onClick={() => setPinned.mutate({ noteId: id, isPinned: !pinned })} aria-label={pinned ? 'Unpin' : 'Pin to top'} title={pinned ? 'Unpin' : 'Pin to top'}>
                          {pinned ? <PushPinSlash className="h-3.5 w-3.5" /> : <PushPin className="h-3.5 w-3.5" />}
                        </button>
                        <button type="button" className={cn(iconButton, 'hover:text-red-600')} onClick={() => deleteNote.mutate({ noteId: id, projectId })} aria-label="Delete" title="Delete">
                          <Trash className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    </div>
                    <p className="mt-0.5 whitespace-pre-wrap text-sm text-[var(--content-header-text)]">{n.detail}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
