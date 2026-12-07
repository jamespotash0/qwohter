/** Knowledge's frame: the page, and a place on the left for Write with AI while it's open. */

import { useState } from 'react';
import { Outlet, useOutletContext } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** Where a page can put its panel, and how it says it's using it. */
export interface KnowledgeFrame { side: HTMLElement | null; setTaken: (on: boolean) => void }
export const useKnowledgeFrame = () => useOutletContext<KnowledgeFrame | null>();

export default function KnowledgeLayout() {
  const [side, setSide] = useState<HTMLElement | null>(null);
  const [taken, setTaken] = useState(false);
  return (
    // Fills the content panel, edge to edge: the panel and the page scroll on their own.
    <div className="-mx-4 -mb-8 -mt-4 flex h-[calc(100dvh-var(--shell-top))] flex-col md:-mx-6 lg:-mx-8 lg:flex-row">
      <aside ref={setSide} aria-label="Write with AI" className={cn('shrink-0 border-[var(--line)]', taken ? 'flex h-[45%] flex-col border-b lg:h-auto lg:w-96 lg:border-b-0 lg:border-r' : 'hidden')} />
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto"><Outlet context={{ side, setTaken } satisfies KnowledgeFrame} /></div>
    </div>
  );
}
