/** Knowledge: the company's help center. Articles by section, search down to the page, and Proposal Style. */

import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MoreHorizontal, PenLine, Plus, Search } from 'lucide-react';
import { InlineError } from '@/components/common/InlineError';
import { message, typeLabel, TYPES } from '@/components/features/knowledge/articleTypes';
import { ArticleIcon } from '@/components/features/knowledge/ArticleIcon';
import { Ask, type Question } from '@/components/features/knowledge/Ask';
import { DropFiles } from '@/components/features/knowledge/DropFiles';
import { SectionDialog } from '@/components/features/knowledge/SectionDialog';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { useArticles, useKnowledgeAccess, useKnowledgeSearch, useKnowledgeWrites, useSections } from '@/hooks/queries/useKnowledge';
import { deleteSection, type ArticleListItem, type KnowledgeSection, type SearchHit } from '@/services/knowledgeService';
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
  const { data: sections = [] } = useSections(orgId);
  const { refresh } = useKnowledgeWrites(orgId);
  const [naming, setNaming] = useState<{ section?: KnowledgeSection } | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const inSection = (id: string) => (articles ?? []).filter((a) => a.section_id === id);
  function askDelete(s: KnowledgeSection) {
    const n = inSection(s.id).length;
    setQuestion({
      title: `Delete ${s.name}?`, text: n ? `${n} article${n === 1 ? '' : 's'} will move to General. Nothing in ${n === 1 ? 'it' : 'them'} is deleted.` : 'This section is empty.', yes: 'Delete', no: 'Cancel',
      onYes: () => void deleteSection(s.id).then(refresh, (e) => setProblem(message(e))),
    });
  }
  useEffect(() => {
    if (text.trim() === query) return;
    const t = setTimeout(() => setParams(text.trim() ? { q: text.trim() } : {}, { replace: true }), 200);
    return () => clearTimeout(t);
  }, [text, query, setParams]);
  const makers = [...new Set((articles ?? []).flatMap((a) => a.manufacturer ?? []))].sort();

  return (
    <div className="px-4 pb-12 pt-4 md:px-8">
      <div className="mb-6 flex items-center justify-between gap-6">
        <h1 className="text-3xl font-bold tracking-tight text-[var(--content-header-text)]">Knowledge</h1>
        {canEdit && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setNaming({})}><Plus className="hidden sm:block" />Add Section</Button>
            <Button asChild size="sm"><Link to="/knowledge/new"><Plus className="hidden sm:block" />Add Article</Link></Button>
          </div>
        )}
      </div>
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
            <section aria-labelledby="k-proposals" className="mb-8">
              <h2 id="k-proposals" className="mb-4 flex min-h-8 items-center text-base font-semibold text-[var(--content-header-text)]">Proposals</h2>
              <div className={squares}><Square to="/knowledge/proposal-style" title="Proposal Style" icon={<PenLine className="h-4 w-4 shrink-0 text-[var(--content-muted-text)]" aria-hidden />} inside={<span className="flex h-full items-center justify-center"><PenLine className="h-12 w-12 stroke-[1.25] text-[var(--content-muted-text)]" /></span>} /></div>
            </section>
            <InlineError message={error && `Couldn't load your articles. ${message(error)}`} className="mb-8" />
            {!articles && !error && <p className={cn(muted, 'mb-8')}>Loading…</p>}
            {articles?.length === 0 && (
              <div className="mb-8 rounded-lg border border-dashed border-[var(--line)] px-4 py-12 text-center">
                <p className="text-sm font-medium text-[var(--content-header-text)]">No articles yet</p>
                <p className={cn(muted, 'mt-1')}>{canEdit ? 'Drop manufacturer specs and SOPs here, or add an article.' : 'Owners and admins can add manufacturer specs and SOPs here.'}</p>
              </div>
            )}
            <InlineError message={problem} className="mb-8" />
            {TYPES.map((t) => <Section key={t.type} name={t.section} add={canEdit ? `type=${t.type}` : null} articles={(articles ?? []).filter((a) => a.type === t.type && !a.section_id)} />)}
            {articles && sections.map((x) => (
              <Section key={x.id} name={x.name} add={canEdit ? `section=${x.id}` : null} articles={inSection(x.id)} keepEmpty={!!canEdit}
                menu={canEdit && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Change ${x.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuItem onSelect={() => setNaming({ section: x })}>Rename</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => askDelete(x)}>Delete</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )} />
            ))}
          </>
        )}
      </div>
      {orgId && naming && <SectionDialog orgId={orgId} {...naming} onClose={() => setNaming(null)} />}
      <Ask question={question} onClose={() => setQuestion(null)} />
      {orgId && dropped.length > 0 && <DropFiles orgId={orgId} files={dropped} manufacturers={makers} onClose={() => setDropped([])} />}
    </div>
  );
}

const squares = 'grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-4 sm:grid-cols-[repeat(auto-fill,13rem)]';

/** A square with a look inside above its name. */
function Square({ to, inside, icon, title, note }: { to: string; inside: ReactNode; icon: ReactNode; title: string; note?: string }) {
  return (
    <Link to={to} title={title} className="group flex aspect-square flex-col overflow-hidden rounded-lg border border-[var(--line)] text-sm transition-shadow hover:shadow-[var(--menu-shadow)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span aria-hidden className="block min-h-0 flex-1 overflow-hidden border-b border-[var(--line)] bg-[var(--sidebar-nav-bg-hover)]">{inside}</span>
      <span className="block p-3">
        <span className="flex items-center gap-2 font-medium text-[var(--content-header-text)]">{icon}<span className="truncate">{title}</span></span>
        {note && <span className={cn(muted, 'block truncate pl-6')}>{note}</span>}
      </span>
    </Link>
  );
}

// The first page of its file, else how its text begins, set small like a page seen from afar.
const Inside = ({ a }: { a: ArticleListItem }) => (!a.thumb && !a.preview.trim()
  ? <span className="flex h-full items-center justify-center"><ArticleIcon icon={a.icon} type={a.type} size="lg" /></span>
  : a.thumb
  ? <img src={a.thumb} alt="" loading="lazy" className="mx-auto mt-3 w-4/5 rounded-t border border-b-0 border-[var(--line)] bg-white" />
  : <span className="mx-auto mt-3 block h-full w-4/5 overflow-hidden whitespace-pre-line rounded-t border border-b-0 border-[var(--line)] bg-[var(--content-bg)] p-3 text-[0.5rem] leading-3 text-[var(--content-header-text)]">{a.preview.trim()}</span>);

/** `add`: the new article's starting place, for people who can add. Our own sections only show once they have something. */
function Section({ name, articles, add, menu, keepEmpty = false }: { name: string; articles: ArticleListItem[]; add: string | null; menu?: ReactNode; keepEmpty?: boolean }) {
  const id = useId();
  if (!articles.length && !keepEmpty) return null;
  // Makers together, then by title.
  const sorted = [...articles].sort((a, b) => (a.manufacturer ?? '\uffff').localeCompare(b.manufacturer ?? '\uffff') || a.title.localeCompare(b.title));
  return (
    <section aria-labelledby={id} className="mb-8">
      <div className="mb-4 flex min-h-8 items-center gap-1"><h2 id={id} className="text-base font-semibold text-[var(--content-header-text)]">{name}</h2>{menu}</div>
      <div className={squares}>
        {sorted.map((a) => <Square key={a.id} to={`/knowledge/${a.id}`} title={a.title} icon={<ArticleIcon icon={a.icon} type={a.type} />} inside={<Inside a={a} />} {...(a.manufacturer ? { note: a.manufacturer } : {})} />)}
        {add && (
          <Link to={`/knowledge/new?${add}`} aria-label={`Add to ${name}`} title={`Add to ${name}`} className="flex aspect-square items-center justify-center rounded-lg border border-dashed border-[var(--line)] text-[var(--content-muted-text)] hover:bg-[var(--sidebar-nav-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Plus className="h-6 w-6" aria-hidden /></Link>
        )}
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
