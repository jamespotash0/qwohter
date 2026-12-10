// One comment with its threaded replies, reply box, and edit/delete for its author.

import { useState, useMemo, useEffect } from 'react';
import { cn } from '@/lib/utils';

/**
 * Format time elapsed in compact format
 * Returns formatted string and refresh interval in ms
 */
function getTimeAgo(date: Date): { text: string; interval: number } {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSeconds = Math.floor(diffMs / 1000);

  // A seconds counter beside text people are reading is noise.
  if (diffSeconds < 60) {
    return { text: 'just now', interval: 30000 };
  }

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return { text: `${diffMinutes}m`, interval: 60000 }; // Update every minute
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return { text: `${diffHours}h`, interval: 60000 }; // Update every minute to catch hour changes
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return { text: `${diffDays}d`, interval: 3600000 }; // Update every hour
  }

  const diffWeeks = Math.floor(diffDays / 7);
  if (diffWeeks < 52) {
    return { text: `${diffWeeks}w`, interval: 86400000 }; // Update every day
  }

  const diffYears = Math.floor(diffDays / 365);
  return { text: `${diffYears}y`, interval: 86400000 }; // Update every day
}

/**
 * Hook for real-time updating time ago display
 */
function useTimeAgo(dateString: string): string {
  const [timeAgo, setTimeAgo] = useState(() => getTimeAgo(new Date(dateString)).text);

  useEffect(() => {
    const update = () => {
      const { text, interval } = getTimeAgo(new Date(dateString));
      setTimeAgo(text);
      return interval;
    };

    // Initial update
    let nextInterval = update();

    // Set up recurring updates with dynamic interval
    let timeoutId: NodeJS.Timeout;
    const scheduleNext = () => {
      timeoutId = setTimeout(() => {
        nextInterval = update();
        scheduleNext();
      }, nextInterval);
    };
    scheduleNext();

    return () => clearTimeout(timeoutId);
  }, [dateString]);

  return timeAgo;
}
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  DotsThree,
  PencilSimple,
  Trash,
  ChatCircle,
  CaretDown,
  CaretRight,
} from '@phosphor-icons/react';
import { MentionInput } from './MentionInput';
import type { TaskComment, MentionSuggestion } from '@/lib/types/taskComments';

interface TaskCommentItemProps {
  comment: TaskComment;
  currentUserId?: string;
  members: MentionSuggestion[];
  onEdit: (commentId: string, content: string, mentions: string[]) => void;
  onDelete: (commentId: string) => void;
  onReply: (parentId: string, content: string, mentions: string[]) => void;
  isReply?: boolean;
  depth?: number;
}

export function TaskCommentItem({
  comment,
  currentUserId,
  members,
  onEdit,
  onDelete,
  onReply,
  isReply = false,
  depth = 0,
}: TaskCommentItemProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(comment.content);
  const [editMentions, setEditMentions] = useState<string[]>(comment.mentions || []);
  const [isReplying, setIsReplying] = useState(false);
  const [replyContent, setReplyContent] = useState('');
  const [replyMentions, setReplyMentions] = useState<string[]>([]);
  const [isThreadCollapsed, setIsThreadCollapsed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isOwner = currentUserId === comment.user_id;
  const hasReplies = comment.replies && comment.replies.length > 0;
  const replyCount = comment.replies?.length || 0;

  // Real-time updating timestamp
  const timeAgo = useTimeAgo(comment.created_at);

  // Get display name with fallbacks
  const displayName = useMemo(() => {
    if (comment.user?.full_name && comment.user.full_name !== 'Unknown User') {
      return comment.user.full_name;
    }
    if (comment.user?.email) {
      return comment.user.email.split('@')[0];
    }
    return 'Unknown User';
  }, [comment.user]);

  const getInitials = (name?: string | null) =>
    !name || name === 'Unknown User' ? '?' : name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2);

  // Render content with styled mentions
  const renderContent = useMemo(() => {
    const content = isEditing ? editContent : comment.content;
    // Handle undefined/null content
    if (!content) return null;
    // Highlight known names only, longest first, so "@Jane Doe please" marks just "@Jane Doe".
    const names = members.map((m) => m.display).sort((a, b) => b.length - a.length)
      .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!names.length) return content;
    const parts = content.split(new RegExp(`(@(?:${names.join('|')}))`, 'g'));

    return parts.map((part, index) => {
      // Check if this part is a mention (starts with @)
      if (part.startsWith('@') && part.length > 1) {
        return (
          <span key={index} className="px-1 rounded bg-[var(--accent-cream)] text-[var(--brand-coral-ink)] font-medium">
            {part}
          </span>
        );
      }
      return <span key={index}>{part}</span>;
    });
  }, [comment.content, editContent, isEditing, members]);

  const handleSaveEdit = () => {
    if (editContent.trim()) {
      onEdit(comment.id, editContent.trim(), editMentions);
      setIsEditing(false);
    }
  };

  const handleCancelEdit = () => {
    setEditContent(comment.content);
    setEditMentions(comment.mentions || []);
    setIsEditing(false);
  };

  const handleSubmitReply = () => {
    if (replyContent.trim()) {
      onReply(comment.id, replyContent.trim(), replyMentions);
      setReplyContent('');
      setReplyMentions([]);
      setIsReplying(false);
    }
  };

  // Calculate left margin for nested replies (max visual indentation at depth 4)
  const getMarginClass = () => {
    if (!isReply) return '';
    if (depth >= 4) return 'ml-4'; // Cap indentation at depth 4
    if (depth >= 2) return 'ml-5';
    return 'ml-6';
  };
  const marginClass = getMarginClass();

  return (
    <div className={cn('group/comment', marginClass)}>
      <div className="flex gap-2">
        {/* Avatar */}
        <Avatar className="h-6 w-6 flex-shrink-0">
          <AvatarFallback className="bg-[var(--accent-cream)] text-[var(--brand-coral-ink)] text-[10px] font-medium">
            {getInitials(displayName)}
          </AvatarFallback>
        </Avatar>

        {/* Content */}
        <div className="flex-1 min-w-0">
          {/* Header Row - Name, Time, Reply, Menu inline */}
          <div className="flex items-center gap-1.5 mb-0.5">
            <span className="text-sm font-medium text-[var(--content-header-text)]">
              {displayName}
            </span>
            <span className="text-xs text-[var(--content-muted-text)]">
              {timeAgo}
            </span>
            {comment.is_edited && (
              <span className="text-xs text-[var(--content-muted-text)]">(edited)</span>
            )}

            {/* Inline Actions - Next to time, always visible */}
            {!isEditing && (
              <div className="flex items-center gap-0.5">
                {/* Reply button - always available for infinite nesting */}
                <button
                  type="button"
                  onClick={() => setIsReplying(!isReplying)}
                  className="p-1 rounded hover:bg-[var(--accent-cream)] text-[var(--content-muted-text)] hover:text-[var(--brand-coral-ink)] transition-colors"
                  title="Reply"
                  aria-label="Reply"
                >
                  <ChatCircle className="w-3.5 h-3.5" />
                </button>

                {/* Edit/Delete menu (only for owner) */}
                {isOwner && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button type="button" aria-label="Comment actions" className="p-1 rounded hover:bg-[var(--accent-cream)] text-[var(--content-muted-text)] hover:text-[var(--content-header-text)] transition-colors">
                        <DotsThree className="w-3.5 h-3.5" weight="bold" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-24 min-w-0">
                      <DropdownMenuItem
                        onClick={() => setIsEditing(true)}
                        className="gap-1.5 text-xs py-1"
                      >
                        <PencilSimple className="w-3 h-3" />
                        Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => setConfirmDelete(true)}
                        className="gap-1.5 text-xs py-1 text-[var(--status-lost-text)] focus:text-[var(--status-lost-text)]"
                      >
                        <Trash className="w-3 h-3" />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            )}
          </div>

          {/* Comment body */}
          {isEditing ? (
            <div className="space-y-1.5 mt-1">
              <MentionInput
                value={editContent}
                onChange={(val, mentions) => {
                  setEditContent(val);
                  setEditMentions(mentions);
                }}
                members={members}
                minRows={1}
                autoFocus
                className="text-sm"
              />
              <div className="flex gap-1">
                <Button
                  size="sm"
                  onClick={handleSaveEdit}
                  className="h-7 text-xs px-3"
                >
                  Save
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={handleCancelEdit}
                  className="h-7 text-xs px-3"
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="text-sm leading-6 text-[var(--content-body-text)] whitespace-pre-wrap break-words">
              {renderContent}
            </div>
          )}

          {confirmDelete && (
            <div role="alert" className="mt-1.5 flex items-center gap-2 text-sm text-[var(--content-body-text)]">
              Delete this comment?
              <Button size="sm" variant="destructive" className="h-7 text-xs px-3" onClick={() => { setConfirmDelete(false); onDelete(comment.id); }}>
                Delete
              </Button>
              <Button size="sm" variant="ghost" className="h-7 text-xs px-3" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
            </div>
          )}

          {/* Reply input */}
          {isReplying && (
            <div className="mt-2 space-y-1.5">
              <MentionInput
                value={replyContent}
                onChange={(val, mentions) => {
                  setReplyContent(val);
                  setReplyMentions(mentions);
                }}
                members={members}
                placeholder="Reply, @ to notify someone. ⌘↵ to send"
                minRows={1}
                autoFocus
                onSubmit={handleSubmitReply}
                className="text-sm"
              />
              <div className="flex gap-1">
                <Button
                  size="sm"
                  onClick={handleSubmitReply}
                  disabled={!replyContent.trim()}
                  className="h-7 text-xs px-3"
                >
                  Reply
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setIsReplying(false);
                    setReplyContent('');
                  }}
                  className="h-7 text-xs px-3"
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {/* Threaded Replies with Collapse Toggle */}
          {hasReplies && (
            <div className="mt-2">
              {/* Thread collapse toggle */}
              <button
                onClick={() => setIsThreadCollapsed(!isThreadCollapsed)}
                className="flex items-center gap-1 text-xs text-[var(--content-muted-text)] hover:text-[var(--content-header-text)] transition-colors mb-1.5 py-0.5"
              >
                {isThreadCollapsed ? (
                  <>
                    <CaretRight className="w-3 h-3" weight="bold" />
                    <span>{replyCount} {replyCount === 1 ? 'reply' : 'replies'}</span>
                  </>
                ) : (
                  <>
                    <CaretDown className="w-3 h-3" weight="bold" />
                    <span>Hide {replyCount === 1 ? 'reply' : 'replies'}</span>
                  </>
                )}
              </button>

              {/* Replies */}
              {!isThreadCollapsed && (
                <div className="space-y-2 pt-1">
                  {comment.replies!.map((reply) => (
                    <TaskCommentItem
                      key={reply.id}
                      comment={reply}
                      currentUserId={currentUserId}
                      members={members}
                      onEdit={onEdit}
                      onDelete={onDelete}
                      onReply={onReply}
                      isReply
                      depth={depth + 1}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
