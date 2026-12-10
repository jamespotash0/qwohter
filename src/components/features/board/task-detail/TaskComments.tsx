// The panel's comments: a box to write one (@ notifies, ⌘↵ sends) and the threaded list.
import { useState } from 'react';
import { PaperPlaneTilt } from '@phosphor-icons/react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import type { MentionSuggestion, TaskComment } from '@/lib/types/taskComments';
import { initials } from '../AssigneePicker';
import { MentionInput } from './MentionInput';
import { TaskCommentItem } from './TaskCommentItem';

const spinner = 'animate-spin w-4 h-4 border-2 border-coral border-t-transparent rounded-full';

export function TaskComments({ comments, isLoading, currentUserId, currentUserName, members, onAdd, onEdit, onDelete }: {
  comments: TaskComment[];
  isLoading: boolean;
  currentUserId?: string;
  currentUserName?: string | null;
  members: MentionSuggestion[];
  onAdd?: (content: string, mentions: string[], parentId?: string) => void;
  onEdit?: (commentId: string, content: string, mentions: string[]) => void;
  onDelete?: (commentId: string) => void;
}) {
  const [newComment, setNewComment] = useState('');
  const [newCommentMentions, setNewCommentMentions] = useState<string[]>([]);
  const topLevelComments = comments.filter((c) => !c.parent_id);

  const handleAddComment = () => {
    if (!newComment.trim() || !onAdd) return;
    onAdd(newComment.trim(), newCommentMentions);
    setNewComment('');
    setNewCommentMentions([]);
  };

  return (
    <>
    <div className="flex gap-2 mb-4">
      <Avatar className="h-6 w-6 flex-shrink-0 mt-1.5">
        <AvatarFallback className="bg-[var(--accent-cream)] text-[var(--brand-coral-ink)] text-[10px] font-medium">{initials(currentUserName)}</AvatarFallback>
      </Avatar>
      <div className="relative flex-1">
        <MentionInput
          value={newComment}
          onChange={(val, mentions) => { setNewComment(val); setNewCommentMentions(mentions); }}
          members={members}
          placeholder="Comment, @ to notify someone. ⌘↵ to send"
          minRows={1}
          onSubmit={handleAddComment}
          className="text-sm pr-11"
        />
        {newComment.trim() && (
          <button
            type="button"
            onClick={handleAddComment}
            aria-label="Send comment"
            className="absolute bottom-2 right-2 h-7 w-7 flex items-center justify-center rounded-[var(--radius-menu-item)] bg-gray-100 text-[var(--content-header-text)] hover:bg-gray-200 transition-colors"
          >
            <PaperPlaneTilt className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>

    {isLoading ? (
      <div className="flex justify-center py-4"><div className={spinner} /></div>
    ) : topLevelComments.length > 0 ? (
      <div className="space-y-4">
        {topLevelComments.map((comment) => (
          <TaskCommentItem
            key={comment.id}
            comment={comment}
            currentUserId={currentUserId}
            members={members}
            onEdit={(id, content, mentions) => onEdit?.(id, content, mentions)}
            onDelete={(id) => onDelete?.(id)}
            onReply={(parentId, content, mentions) => onAdd?.(content, mentions, parentId)}
          />
        ))}
      </div>
    ) : (
      <p className="text-sm text-[var(--content-muted-text)]">No comments yet</p>
    )}
    </>
  );
}
