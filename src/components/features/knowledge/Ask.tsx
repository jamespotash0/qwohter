/** One yes-or-no question. */

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export interface Question { title: string; text: string; yes: string; no: string; onYes: () => void; onNo?: () => void }

export function Ask({ question: q, onClose }: { question: Question | null; onClose: () => void }) {
  return (
    <AlertDialog open={!!q} onOpenChange={(o) => { if (!o) onClose(); }}>
      {q && (
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{q.title}</AlertDialogTitle><AlertDialogDescription>{q.text}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel onClick={q.onNo}>{q.no}</AlertDialogCancel><AlertDialogAction onClick={q.onYes}>{q.yes}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
}
