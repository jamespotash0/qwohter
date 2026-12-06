// Delete confirm that needs "delete" typed first, for deletes that cascade.
import { useEffect, useState } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const CONFIRM_TEXT = 'delete';

interface TypeToDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  /** Noun for the title and button, e.g. "task". */
  noun: string;
  consequence: string;
  name: string;
  reference?: string;
  isLoading?: boolean;
}

export function TypeToDeleteDialog({
  open,
  onOpenChange,
  onConfirm,
  noun,
  consequence,
  name,
  reference,
  isLoading = false,
}: TypeToDeleteDialogProps) {
  const [value, setValue] = useState('');
  const canConfirm = value.toLowerCase() === CONFIRM_TEXT;

  useEffect(() => {
    if (open) setValue('');
  }, [open]);

  const confirm = () => {
    if (!isLoading && canConfirm) onConfirm();
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => !isLoading && onOpenChange(next)}>
      <AlertDialogContent className="max-w-sm">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {noun}?</AlertDialogTitle>
          <AlertDialogDescription>{consequence}</AlertDialogDescription>
        </AlertDialogHeader>

        <p className="text-sm font-semibold text-[var(--content-header-text)]">
          {reference && <span className="mr-1.5">{reference}:</span>}
          {name}
        </p>

        <div className="space-y-2">
          <label htmlFor="type-to-delete" className="block text-sm text-[var(--content-muted-text)]">
            Type <span className="font-mono font-semibold text-destructive">{CONFIRM_TEXT}</span> to confirm
          </label>
          <Input
            id="type-to-delete"
            autoFocus
            autoComplete="off"
            className="font-mono"
            value={value}
            placeholder={CONFIRM_TEXT}
            disabled={isLoading}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && confirm()}
          />
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={isLoading}>Cancel</AlertDialogCancel>
          {/* A plain button: AlertDialogAction would close before the parent's mutation runs. */}
          <Button variant="destructive" disabled={isLoading || !canConfirm} onClick={confirm}>
            {isLoading ? 'Deleting…' : `Delete ${noun}`}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
