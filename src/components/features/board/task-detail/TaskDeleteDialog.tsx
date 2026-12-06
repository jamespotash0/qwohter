import { TypeToDeleteDialog } from '@/components/common/TypeToDeleteDialog';

interface TaskDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  taskTitle: string;
  taskReference?: string;
  isLoading?: boolean;
}

export function TaskDeleteDialog({ taskTitle, taskReference, ...props }: TaskDeleteDialogProps) {
  return (
    <TypeToDeleteDialog
      {...props}
      noun="task"
      consequence="This permanently deletes the task with its comments and attachments."
      name={taskTitle}
      reference={taskReference}
    />
  );
}
