// The task panel's comments, attachments and activity, with the notifications a comment sends.
import * as Sentry from '@sentry/react';
import { toast } from '@/components/ui/sonner';
import { attempt } from '@/components/features/board/failed';
import {
  useTaskComments,
  useCreateTaskComment,
  useUpdateTaskComment,
  useDeleteTaskComment,
  useTaskAttachments,
  useUploadTaskAttachment,
  useDeleteTaskAttachment,
  useTaskActivity,
} from '@/hooks/useTaskComments';
import { notifyTaskCommentMention, notifyTaskCommentAdded, notifyTaskCommentReply } from '@/services/notificationService';
import type { ProjectTask } from '@/lib/types/projectTasks';
import type { TaskAttachment } from '@/lib/types/taskComments';

interface Person { user_id: string; full_name?: string | null }

export function useTaskPanel(
  selectedTask: ProjectTask | null,
  organizationId: string,
  user: { id: string; email?: string } | null,
  activeMembers: Person[],
) {
  // Task comments and attachments hooks (only fetch when task is selected)
  const { data: taskComments = [], isLoading: isLoadingComments } = useTaskComments(selectedTask?.id);
  const { data: taskAttachments = [], isLoading: isLoadingAttachments } = useTaskAttachments(selectedTask?.id);
  const { data: taskActivities = [], isLoading: isLoadingActivities } = useTaskActivity(selectedTask?.id);
  // Get current user's profile for optimistic comment updates
  const currentUserProfile = activeMembers.find((m) => m.user_id === user?.id);
  const createComment = useCreateTaskComment(selectedTask?.id || '', organizationId, {
    id: user?.id || '',
    full_name: currentUserProfile?.full_name,
    email: user?.email,
  });
  const updateComment = useUpdateTaskComment(selectedTask?.id || '');
  const deleteComment = useDeleteTaskComment(selectedTask?.id || '');
  const uploadAttachment = useUploadTaskAttachment(selectedTask?.id || '', organizationId);
  const deleteAttachment = useDeleteTaskAttachment(selectedTask?.id || '');

  // Comment handlers with notifications
  const handleAddComment = async (content: string, mentions: string[], parentId?: string) => {
    if (!selectedTask || !user) return;

    try {
      await createComment.mutateAsync({
        content,
        mentions,
        parent_id: parentId,
      });

      const commenterName = currentUserProfile?.full_name || user.email || 'Someone';

      // Send notifications (non-blocking)
      if (mentions.length > 0) {
        notifyTaskCommentMention({
          organizationId,
          taskId: selectedTask.id,
          taskTitle: selectedTask.title,
          taskReference: selectedTask.reference || undefined,
          commentId: '', // Will be set by the notification service
          commentContent: content,
          commenterName,
          commenterId: user.id,
          mentionedUserIds: mentions,
        }).catch(console.error);
      }

      // Notify assignees other than the commenter (mentioned people already got a mention)
      for (const assigneeId of selectedTask.assignee_ids ?? []) {
        if (assigneeId === user.id || mentions.includes(assigneeId) || parentId) continue;
        notifyTaskCommentAdded({
          organizationId,
          taskId: selectedTask.id,
          taskTitle: selectedTask.title,
          taskReference: selectedTask.reference || undefined,
          commentId: '',
          commentContent: content,
          commenterName,
          commenterId: user.id,
          assigneeId,
        }).catch(console.error);
      }

      // Notify parent comment author if this is a reply
      if (parentId) {
        const parentComment = taskComments.find(c => c.id === parentId);
        if (parentComment && parentComment.user_id !== user.id) {
          notifyTaskCommentReply({
            organizationId,
            taskId: selectedTask.id,
            taskTitle: selectedTask.title,
            taskReference: selectedTask.reference || undefined,
            commentId: '',
            commentContent: content,
            commenterName,
            commenterId: user.id,
            parentCommentUserId: parentComment.user_id,
          }).catch(console.error);
        }
      }
    } catch (error) {
      Sentry.captureException(error);
      toast.error("Couldn't add the comment. Please try again.");
    }
  };

  const handleEditComment = (commentId: string, content: string, mentions: string[]) =>
    attempt('save the comment', () => updateComment.mutateAsync({ commentId, input: { content, mentions } }));
  const handleDeleteComment = (commentId: string) => attempt('delete the comment', () => deleteComment.mutateAsync(commentId));
  const handleUploadAttachment = (file: File) => attempt(`attach ${file.name}`, () => uploadAttachment.mutateAsync(file));
  const handleDeleteAttachment = (attachment: TaskAttachment) =>
    attempt('remove the attachment', () => deleteAttachment.mutateAsync(attachment));

  return {
    comments: taskComments,
    isLoadingComments,
    onAddComment: handleAddComment,
    onEditComment: handleEditComment,
    onDeleteComment: handleDeleteComment,
    attachments: taskAttachments,
    isLoadingAttachments,
    isUploadingAttachment: uploadAttachment.isPending,
    onUploadAttachment: handleUploadAttachment,
    onDeleteAttachment: handleDeleteAttachment,
    activities: taskActivities,
    isLoadingActivities,
  };
}
