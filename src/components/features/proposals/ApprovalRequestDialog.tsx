/**
 * Approval Request Dialog
 *
 * Shown when a Member tries to submit a proposal and approval is required.
 * Allows them to add an optional comment before requesting approval.
 */

import { useEffect, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { ShieldCheck, Loader2 } from 'lucide-react';
import { InlineError } from '@/components/common/InlineError';

interface ApprovalRequestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  proposalNumber?: string;
  onConfirm: (comment?: string) => Promise<void>;
}

export function ApprovalRequestDialog({
  open,
  onOpenChange,
  proposalNumber,
  onConfirm,
}: ApprovalRequestDialogProps) {
  const [comment, setComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Clear stale errors whenever the dialog opens or closes.
  useEffect(() => setError(null), [open]);

  const handleConfirm = async (e: React.MouseEvent) => {
    // AlertDialogAction closes on click; stay open until the request succeeds.
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      await onConfirm(comment.trim() || undefined);
      setComment('');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to request approval');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancel = () => {
    setComment('');
    onOpenChange(false);
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-sm">
        <AlertDialogHeader>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-amber-600" />
            </div>
            <AlertDialogTitle>
              Approval required
            </AlertDialogTitle>
          </div>
          <AlertDialogDescription>
            {proposalNumber ? (
              <>Submitting <span className="font-medium text-[var(--content-header-text)]">{proposalNumber}</span> requires approval from an admin.</>
            ) : (
              <>This action requires approval from an admin before it can be completed.</>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="py-4">
          <Label htmlFor="approval-comment" className="text-sm font-medium text-[var(--content-muted-text)]">
            Comment <span className="text-[var(--content-muted-text)] font-normal">(optional)</span>
          </Label>
          <Textarea
            id="approval-comment"
            placeholder="e.g. Margin is under 30% because of the freight"
            value={comment}
            onChange={(e) => { setComment(e.target.value); setError(null); }}
            className="mt-2 resize-none"
            rows={3}
            disabled={isSubmitting}
          />
          <InlineError message={error} className="mt-3" />
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel onClick={handleCancel} disabled={isSubmitting}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            disabled={isSubmitting}
            className="bg-coral hover:bg-coral-dark text-white"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Requesting...
              </>
            ) : (
              'Request Approval'
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
