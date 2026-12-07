/** An article's emoji, or its type's icon. */

import { useState } from 'react';
import type { ArticleType } from '@shared/knowledge/read.ts';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { typeOf } from './articleTypes';

export function ArticleIcon({ icon, type, size = 'sm' }: { icon: string | null; type: ArticleType; size?: 'sm' | 'lg' }) {
  const Icon = typeOf(type).icon;
  return icon
    ? <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center leading-none', size === 'lg' ? 'h-12 w-12 text-5xl' : 'h-4 w-4 text-sm')}>{icon}</span>
    : <Icon aria-hidden className={cn('shrink-0 text-[var(--content-muted-text)]', size === 'lg' ? 'h-12 w-12 stroke-[1.25]' : 'h-4 w-4')} />;
}

// Things a wall dealer files, rather than every emoji there is.
const CHOICES = ['📄', '📋', '✅', '📌', '⭐', '⚠️', '🚧', '🛠️', '🔧', '🔩', '🪛', '🔨', '📐', '📏', '🧱', '🚪', '🪟', '🏢', '🏗️', '🏫', '🏨', '🏥', '🔊', '🔇', '🔥', '🎨', '🚚', '📦', '🪜', '👷', '🦺', '📞', '✉️', '📅', '⏱️', '💲', '🧾', '🖊️', '📷', '🗺️', '🔑', '💡'];

export function IconPicker({ icon, type, onPick }: { icon: string | null; type: ArticleType; onPick: (icon: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const pick = (i: string | null) => { onPick(i); setOpen(false); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><button type="button" aria-label="Change icon" title="Change icon" className="-ml-2 rounded-lg p-2 hover:bg-[var(--sidebar-nav-bg-hover)]"><ArticleIcon icon={icon} type={type} size="lg" /></button></PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2">
        <div className="grid grid-cols-7 gap-1">
          {CHOICES.map((c) => <button key={c} type="button" aria-label={`Use ${c}`} onClick={() => pick(c)} className={cn('flex h-9 items-center justify-center rounded text-xl hover:bg-[var(--sidebar-nav-bg-hover)]', c === icon && 'bg-[var(--sidebar-nav-bg-hover)]')}>{c}</button>)}
        </div>
        {icon && <button type="button" onClick={() => pick(null)} className="mt-2 w-full rounded px-2 py-1.5 text-left text-sm hover:bg-[var(--sidebar-nav-bg-hover)]">Remove icon</button>}
      </PopoverContent>
    </Popover>
  );
}
