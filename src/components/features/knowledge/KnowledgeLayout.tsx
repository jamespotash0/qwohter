/** Knowledge's frame: every article listed on the left, the open one on the right. Write with AI takes the left side while it's open. */

import { useState } from 'react';
import { NavLink, Outlet, useOutletContext } from 'react-router-dom';
import { Home, PenLine, Plus } from 'lucide-react';
import { useArticles, useKnowledgeAccess } from '@/hooks/queries/useKnowledge';
import { cn } from '@/lib/utils';
import { ArticleIcon } from './ArticleIcon';
import { TYPES } from './articleTypes';

/** Where a page can put a panel in place of the list, and how it says it's using it. */
export interface KnowledgeFrame { side: HTMLElement | null; setTaken: (on: boolean) => void }
export const useKnowledgeFrame = () => useOutletContext<KnowledgeFrame | null>();

const item = ({ isActive }: { isActive: boolean }) =>
  cn('flex items-center gap-2 rounded-md px-2 py-1 text-sm text-[var(--content-header-text)] hover:bg-[var(--sidebar-nav-bg-hover)]', isActive && 'bg-[var(--sidebar-nav-bg-hover)] font-medium');

export default function KnowledgeLayout() {
  const { orgId, canEdit } = useKnowledgeAccess();
  const { data: articles = [] } = useArticles(orgId);
  const [side, setSide] = useState<HTMLElement | null>(null);
  const [taken, setTaken] = useState(false);
  return (
    // Fills the content panel, edge to edge: the list and the page scroll on their own.
    <div className="-mx-4 -mb-8 -mt-4 flex h-[calc(100dvh-var(--shell-top))] flex-col md:-mx-6 lg:-mx-8 lg:flex-row">
      <nav aria-label="Articles" className={cn('hidden w-60 shrink-0 overflow-y-auto border-r border-[var(--line)] px-2 py-4', !taken && 'lg:block')}>
        <NavLink end to="/knowledge" className={item}><Home className="h-4 w-4 text-[var(--content-muted-text)]" aria-hidden />All articles</NavLink>
        <NavLink to="/knowledge/proposal-style" className={item}><PenLine className="h-4 w-4 text-[var(--content-muted-text)]" aria-hidden />Proposal Style</NavLink>
        {TYPES.map((t) => {
          const mine = articles.filter((a) => a.type === t.type);
          if (!mine.length && !canEdit) return null;
          return (
            <div key={t.type} className="group mt-6">
              <div className="flex h-7 items-center justify-between pl-2 text-sm text-[var(--content-muted-text)]">
                {t.section}
                {canEdit && <NavLink to={`/knowledge/new?type=${t.type}`} className="rounded p-1 opacity-0 hover:bg-[var(--sidebar-nav-bg-hover)] focus-visible:opacity-100 group-hover:opacity-100" aria-label={`Add to ${t.section}`} title={`Add to ${t.section}`}><Plus className="h-4 w-4" /></NavLink>}
              </div>
              {mine.map((a) => <NavLink key={a.id} to={`/knowledge/${a.id}`} className={item}><ArticleIcon icon={a.icon} type={a.type} /><span className="truncate">{a.title}</span></NavLink>)}
            </div>
          );
        })}
      </nav>
      <aside ref={setSide} aria-label="Write with AI" className={cn('shrink-0 border-[var(--line)]', taken ? 'flex h-[45%] flex-col border-b lg:h-auto lg:w-96 lg:border-b-0 lg:border-r' : 'hidden')} />
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto"><Outlet context={{ side, setTaken } satisfies KnowledgeFrame} /></div>
    </div>
  );
}
