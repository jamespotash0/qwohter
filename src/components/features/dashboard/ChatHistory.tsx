/** The dashboard's chat list: New chat on top, past chats by age. A column on desktop, a sheet below lg. */

import { useState } from 'react';
import { PencilSimpleLine, SidebarSimple, X } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { groupChats, type SavedChat } from '@/lib/askChats';
import { cn } from '@/lib/utils';

interface Props<T> {
  chats: SavedChat<T>[];
  /** The open chat; null on the home view. */
  activeId: string | null;
  /** An answer is on its way; leaving now would drop it into the wrong chat. */
  busy: boolean;
  onNew: () => void;
  onOpen: (chat: SavedChat<T>) => void;
  onDelete: (id: string) => void;
}

const rowClass =
  'w-full rounded-md px-2 py-2 text-left text-sm text-[var(--content-header-text)] transition-colors hover:bg-[var(--table-header-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-60';
const activeClass = 'bg-gray-100 hover:bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-700';

function ChatList<T>({ chats, activeId, busy, onNew, onOpen, onDelete }: Props<T>) {
  return (
    <fieldset disabled={busy} className="flex h-full min-h-0 min-w-0 flex-col gap-4">
      <button type="button" onClick={onNew} aria-current={activeId ? undefined : 'page'} className={cn(rowClass, 'flex shrink-0 items-center gap-2 font-medium', !activeId && activeClass)}>
        <PencilSimpleLine className="h-4 w-4" aria-hidden /> New chat
      </button>
      <nav aria-label="Chat history" className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        {chats.length === 0 && <p className="px-2 text-sm text-[var(--content-muted-text)]">Your past chats will show here.</p>}
        {groupChats(chats).map(g => (
          <section key={g.label}>
            <h2 className="px-2 pb-1 text-xs font-medium text-[var(--content-muted-text)]">{g.label}</h2>
            <ul>
              {g.chats.map(c => (
                <li key={c.id} className="group relative">
                  <button type="button" title={c.title} onClick={() => onOpen(c)} aria-current={c.id === activeId ? 'page' : undefined} className={cn(rowClass, 'block truncate pr-8 lg:pr-2 lg:group-focus-within:pr-8 lg:group-hover:pr-8', c.id === activeId && activeClass)}>
                    {c.title}
                  </button>
                  <button type="button" aria-label={`Delete chat: ${c.title}`} onClick={() => onDelete(c.id)} className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--content-muted-text)] transition-opacity hover:text-[var(--content-header-text)] focus-visible:opacity-100 lg:opacity-0 lg:group-hover:opacity-100">
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
    </fieldset>
  );
}

export function ChatHistory<T>(props: Props<T>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* Negative margins cancel the shell's padding so the divider runs the full height. */}
      <aside className="-mb-8 -ml-8 -mt-4 hidden w-64 shrink-0 border-r border-[var(--line)] px-3 py-4 lg:block">
        <ChatList {...props} />
      </aside>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="sm" className="gap-2 self-start lg:hidden">
            <SidebarSimple className="h-4 w-4" aria-hidden /> Chats
          </Button>
        </SheetTrigger>
        <SheetContent side="left" aria-describedby={undefined} className="flex flex-col gap-4 px-3 py-4">
          <SheetTitle className="px-2 text-base">Chats</SheetTitle>
          <div className="min-h-0 flex-1">
            <ChatList {...props} onNew={() => { props.onNew(); setOpen(false); }} onOpen={c => { props.onOpen(c); setOpen(false); }} />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
