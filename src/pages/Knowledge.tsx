/** Knowledge: the company's help center. Articles by type, search down to the page, and Proposal Style. */

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Plus, Search } from 'lucide-react';
import { InlineError } from '@/components/common/InlineError';
import { PageContent } from '@/components/common/layout';
import { message, typeLabel, TYPES } from '@/components/features/knowledge/articleTypes';
import { DropFiles } from '@/components/features/knowledge/DropFiles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useArticles, useKnowledgeAccess, useKnowledgeSearch } from '@/hooks/queries/useKnowledge';
import type { ArticleListItem, SearchHit } from '@/services/knowledgeService';
import { cn } from '@/lib/utils';

const card = 'divide-y divide-[var(--line)] rounded-lg border border-[var(--line)]';
const rowClass = 'flex items-center gap-4 px-4 py-3 text-sm hover:bg-[var(--content-table-row-hover)]';
const muted = 'text-sm text-[var(--content-muted-text)]';

export default function Knowledge() {
  const { orgId, canEdit } = useKnowledgeAccess();
  const { data: articles, error } = useArticles(orgId);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [dropped, setDropped] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), 200);
    return () => clearTimeout(t);
  }, [text]);
  const makers = [...new Set((articles ?? []).flatMap((a) => a.manufacturer ?? []))].sort();

  return (
    <PageContent title="Knowledge" showPageHeader className="max-w-4xl"
      headerActions={canEdit && <Button asChild size="sm"><Link to="/knowledge/new"><Plus />Add Article</Link></Button>}>
      <div data-drop className={cn('min-h-[60vh] rounded-lg', over && 'outline-dashed outline-2 outline-offset-8 outline-[var(--brand-coral-ink)]')}
        onDragOver={(e) => { if (canEdit && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
        onDrop={(e) => { setOver(false); if (canEdit) { e.preventDefault(); setDropped([...e.dataTransfer.files]); } }}>
        <div className="relative mb-8">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--content-muted-text)]" aria-hidden />
          <Input type="search" aria-label="Search Knowledge" placeholder="Search articles and files" value={text} onChange={(e) => setText(e.target.value)} className="pl-10" />
        </div>
        {query ? <Results orgId={orgId} query={query} /> : (
          <>
            <InlineError message={error && `Couldn't load your articles. ${message(error)}`} className="mb-8" />
            {!articles && !error && <p className={cn(muted, 'mb-8')}>Loading…</p>}
            {articles?.length === 0 && (
              <div className="mb-8 rounded-lg border border-dashed border-[var(--line)] px-4 py-12 text-center">
                <p className="text-sm font-medium text-[var(--content-header-text)]">No articles yet</p>
                <p className={cn(muted, 'mt-1')}>{canEdit ? 'Drop manufacturer specs and SOPs here, or add an article.' : 'Owners and admins can add manufacturer specs and SOPs here.'}</p>
              </div>
            )}
            {TYPES.map((t) => <Section key={t.type} {...t} articles={(articles ?? []).filter((a) => a.type === t.type)} />)}
            <ul className={card}>
              <li>
                <Link to="/knowledge/proposal-style" className={cn(rowClass, 'rounded-lg')}>
                  <span className="min-w-0 flex-1"><span className="block font-medium text-[var(--content-header-text)]">Proposal Style</span><span className={muted}>How your proposals are written: layout, wording, locked text and terms</span></span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[var(--content-muted-text)]" aria-hidden />
                </Link>
              </li>
            </ul>
          </>
        )}
      </div>
      {orgId && dropped.length > 0 && <DropFiles orgId={orgId} files={dropped} manufacturers={makers} onClose={() => setDropped([])} />}
    </PageContent>
  );
}

function Section({ type, section, articles }: { type: string; section: string; articles: ArticleListItem[] }) {
  if (!articles.length) return null;
  // Only specs have a manufacturer, so the other types are one group without a heading.
  const groups = [...new Set(articles.map((a) => a.manufacturer))].sort((a, b) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b)));
  return (
    <section aria-labelledby={`k-${type}`} className="mb-8">
      <h2 id={`k-${type}`} className="mb-2 text-base font-semibold text-[var(--content-header-text)]">{section}</h2>
      <div className={card}>
        {groups.map((g) => (
          <div key={g ?? ''}>
            {type === 'spec' && <h3 className="px-4 pt-3 text-sm text-[var(--content-muted-text)]">{g ?? 'Other'}</h3>}
            <ul>
              {articles.filter((a) => a.manufacturer === g).map((a) => (
                <li key={a.id}>
                  <Link to={`/knowledge/${a.id}`} className={rowClass}>
                    <span className="min-w-0 flex-1 truncate font-medium text-[var(--content-header-text)]">{a.title}</span>
                    {a.files > 0 && <span className={cn(muted, 'shrink-0')}>{a.files} file{a.files === 1 ? '' : 's'}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

const place = (h: SearchHit) => (h.file_id ? [h.filename, h.label ?? (/\.pdf$/i.test(h.filename ?? '') ? `p. ${h.page}` : null)] : [typeLabel(h.type)]).filter(Boolean).join(' · ');

function Results({ orgId, query }: { orgId: string | undefined; query: string }) {
  const { data, error } = useKnowledgeSearch(orgId, query);
  if (error) return <InlineError message={`Search didn't work. ${message(error)}`} />;
  if (!data) return <p className={muted}>Searching…</p>;
  if (!data.length) return <p className={muted}>Nothing found for “{query}”.</p>;
  return (
    <ul className={card}>
      {data.map((h) => (
        <li key={`${h.article_id}-${h.file_id}-${h.page}`}>
          <Link to={`/knowledge/${h.article_id}${h.file_id ? `?file=${h.file_id}&page=${h.page}` : ''}`} className="block px-4 py-3 text-sm hover:bg-[var(--content-table-row-hover)]">
            <span className="block font-medium text-[var(--content-header-text)]">{h.title}</span>
            <span className={cn(muted, 'block truncate')}>{place(h)}</span>
            {h.snippet && <span className="mt-1 line-clamp-2 text-[var(--content-header-text)]">{h.snippet}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
