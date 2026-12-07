/** Knowledge: the company's help center. Articles by type, search down to the page, and Proposal Style. */

import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FileText, ListChecks, PenLine, Plus, Ruler, Search } from 'lucide-react';
import type { ArticleType } from '@shared/knowledge/read.ts';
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
const muted = 'text-sm text-[var(--content-muted-text)]';

export default function Knowledge() {
  const { orgId, canEdit } = useKnowledgeAccess();
  const { data: articles, error } = useArticles(orgId);
  // In the address, so Back from a result returns to the search.
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const [text, setText] = useState(query);
  const [dropped, setDropped] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (text.trim() === query) return;
    const t = setTimeout(() => setParams(text.trim() ? { q: text.trim() } : {}, { replace: true }), 200);
    return () => clearTimeout(t);
  }, [text, query, setParams]);
  const makers = [...new Set((articles ?? []).flatMap((a) => a.manufacturer ?? []))].sort();

  return (
    <PageContent title="Knowledge" showPageHeader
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
            <section aria-labelledby="k-proposals">
              <h2 id="k-proposals" className="mb-4 text-base font-semibold text-[var(--content-header-text)]">Proposals</h2>
              <div className={squares}><Square to="/knowledge/proposal-style" icon={PenLine} title="Proposal Style" note="Layout, wording, locked text and terms" /></div>
            </section>
          </>
        )}
      </div>
      {orgId && dropped.length > 0 && <DropFiles orgId={orgId} files={dropped} manufacturers={makers} onClose={() => setDropped([])} />}
    </PageContent>
  );
}

const ICON: Record<ArticleType, typeof FileText> = { sop: ListChecks, spec: Ruler, general: FileText };
const squares = 'grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-4 sm:grid-cols-[repeat(auto-fill,12rem)]';

function Square({ to, icon: Icon, title, note }: { to: string; icon: typeof FileText; title: string; note: string }) {
  return (
    <Link to={to} className="flex aspect-square flex-col rounded-lg border border-[var(--line)] p-4 text-sm transition-colors hover:border-[var(--brand-coral)] hover:bg-[var(--content-table-row-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Icon className="mb-auto h-6 w-6 shrink-0 text-[var(--brand-coral-ink)]" aria-hidden />
      <span className="mt-4 line-clamp-3 break-words font-medium text-[var(--content-header-text)]" title={title}>{title}</span>
      <span className={cn(muted, 'mt-1 line-clamp-2')}>{note}</span>
    </Link>
  );
}

function Section({ type, section, articles }: { type: ArticleType; section: string; articles: ArticleListItem[] }) {
  if (!articles.length) return null;
  // Makers together, then by title; the maker is on each square.
  const sorted = [...articles].sort((a, b) => (a.manufacturer ?? '\uffff').localeCompare(b.manufacturer ?? '\uffff') || a.title.localeCompare(b.title));
  return (
    <section aria-labelledby={`k-${type}`} className="mb-8">
      <h2 id={`k-${type}`} className="mb-4 text-base font-semibold text-[var(--content-header-text)]">{section}</h2>
      <div className={squares}>
        {sorted.map((a) => (
          <Square key={a.id} to={`/knowledge/${a.id}`} icon={ICON[type]} title={a.title}
            note={[a.manufacturer, a.files > 0 && `${a.files} file${a.files === 1 ? '' : 's'}`].filter(Boolean).join(' · ') || `Updated ${new Date(a.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`} />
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
