import { TypeToDeleteDialog } from '@/components/common/TypeToDeleteDialog';

interface ProjectDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  projectName: string;
  proposalNumber?: string;
  isLoading?: boolean;
}

export function ProjectDeleteDialog({ projectName, proposalNumber, ...props }: ProjectDeleteDialogProps) {
  return (
    <TypeToDeleteDialog
      {...props}
      noun="project"
      consequence="This permanently deletes the project with its tasks, attachments and milestones."
      name={projectName}
      reference={proposalNumber}
    />
  );
}
