/** The paperclip's upload overlay: one big drop area, and Choose Files for the picker. */

import { useState } from 'react';
import { UploadSimple } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onFiles: (files: File[]) => void;
  /** Opens the composer's own file input, so both paths share one handler. */
  onChoose: () => void;
  hint: string;
}

export function UploadDialog({ open, onOpenChange, onFiles, onChoose, hint }: Props) {
  const [over, setOver] = useState(false);
  return (
    <Dialog open={open} onOpenChange={o => { setOver(false); onOpenChange(o); }}>
      <DialogContent className="max-w-lg gap-4 rounded-3xl p-6">
        <DialogTitle className="sr-only">Upload files or photos</DialogTitle>
        <div
          onDragOver={e => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={e => {
            e.preventDefault();
            setOver(false);
            if (e.dataTransfer.files.length) onFiles(Array.from(e.dataTransfer.files));
          }}
          className={cn(
            'flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors duration-200',
            over ? 'border-[var(--brand-coral)] bg-[var(--accent-cream)]' : 'border-[var(--line)]'
          )}
        >
          <span className={cn(
            'mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-cream)] text-[var(--brand-coral-ink)] transition-transform duration-300 ease-out',
            over && 'scale-110 -translate-y-1'
          )}>
            <UploadSimple className="h-6 w-6" weight="bold" aria-hidden />
          </span>
          <p className="text-base font-medium text-[var(--content-header-text)]">Drag files or photos here</p>
          <DialogDescription className="text-sm text-[var(--content-muted-text)]">{hint}</DialogDescription>
        </div>
        <Button onClick={onChoose} className="w-full">Choose Files</Button>
      </DialogContent>
    </Dialog>
  );
}
