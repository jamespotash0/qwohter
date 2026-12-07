/** Add or edit a Knowledge article: title, type, text and files. Nothing changes until Save. */

import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Paperclip, X } from 'lucide-react';
import { InlineError } from '@/components/common/InlineError';
import { PageContent } from '@/components/common/layout';
import { message } from '@/components/features/knowledge/articleTypes';
import { ArticleEditor } from '@/components/features/knowledge/RichText';
import { TypeFields } from '@/components/features/knowledge/TypeFields';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useArticle, useArticles, useKnowledgeAccess, useKnowledgeWrites } from '@/hooks/queries/useKnowledge';
import { removeFile, suggestArticle, type ArticleDraft, type KnowledgeArticle, type KnowledgeFile } from '@/services/knowledgeService';

export default function KnowledgeEdit() {
  const { articleId } = useParams();
  const { orgId, canEdit } = useKnowledgeAccess();
  const { data: article, error } = useArticle(orgId, articleId);
  if (canEdit === false) return <Navigate to={articleId ? `/knowledge/${articleId}` : '/knowledge'} replace />;
  // Removed: the article page says so.
  if (articleId && article === null) return <Navigate to={`/knowledge/${articleId}`} replace />;
  const back = articleId ? `/knowledge/${articleId}` : '/knowledge';
  return (
    <PageContent>
      <div className="max-w-4xl">
        <Link to={back} className="mb-4 inline-flex items-center gap-2 text-sm text-[var(--content-muted-text)] hover:text-[var(--content-header-text)]"><ArrowLeft className="h-4 w-4" />{articleId ? 'Article' : 'Knowledge'}</Link>
        <h1 className="mb-8 text-2xl font-semibold tracking-tight text-[var(--content-header-text)]">{articleId ? 'Edit Article' : 'Add Article'}</h1>
        {error && <InlineError message={`Couldn't load this article. ${message(error)}`} />}
        {orgId && canEdit && (!articleId || article) && <Form key={articleId ?? 'new'} orgId={orgId} article={article ?? null} back={back} />}
      </div>
    </PageContent>
  );
}

function Form({ orgId, article, back }: { orgId: string; article: KnowledgeArticle | null; back: string }) {
  const navigate = useNavigate();
  const { save, refresh } = useKnowledgeWrites(orgId);
  const { data: articles } = useArticles(orgId);
  const [draft, setDraft] = useState<ArticleDraft>({
    title: article?.title ?? '', type: article?.type ?? 'general', manufacturer: article?.manufacturer ?? null, body: article?.body ?? null, bodyText: article?.body_text ?? '',
  });
  // The files as they were when editing began; the article refreshes behind this form.
  const [kept, setKept] = useState<KnowledgeFile[]>(article?.files ?? []);
  const [dropped, setDropped] = useState<KnowledgeFile[]>([]);
  const [added, setAdded] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [naming, setNaming] = useState(false);
  const [dirty, setDirty] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const title = useRef(draft.title);
  title.current = draft.title;
  const set = (d: Partial<ArticleDraft>) => { setDraft((x) => ({ ...x, ...d })); setDirty(true); };

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function attach(files: File[]) {
    if (!files.length) return;
    setAdded((a) => [...a, ...files]);
    setDirty(true);
    if (article || title.current.trim() || naming) return;
    setNaming(true);
    const s = await suggestArticle(orgId, files[0]!);
    setNaming(false);
    // They may have typed a title while it was thinking.
    if (!title.current.trim()) set(s);
  }

  async function submit() {
    if (!draft.title.trim()) { setError('Give the article a title.'); return; }
    setSaving(true);
    setError(null);
    try {
      const { articleId, errors } = await save(article?.id ?? null, draft, added);
      for (const f of dropped) await removeFile(f).catch((e) => errors.push(`${f.filename} wasn't removed: ${message(e)}`));
      refresh();
      navigate(`/knowledge/${articleId}`, { replace: true, state: errors.length ? { errors } : null });
    } catch (e) {
      setError(message(e));
      setSaving(false);
    }
  }

  const fileRow = (key: string, name: string, onRemove: () => void) => (
    <li key={key} className="flex items-center gap-2 py-1 pl-4 pr-1 text-sm">
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label={`Remove ${name}`} onClick={() => { onRemove(); setDirty(true); }}><X /></Button>
    </li>
  );

  return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); void submit(); }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void attach([...e.dataTransfer.files]); } }}>
      <div className="space-y-2">
        <Label htmlFor="k-title" className="inline-flex items-center gap-2">Title</Label>
        {naming && <span className="ml-2 inline-flex items-center gap-2 text-sm text-[var(--content-muted-text)]"><Loader2 className="h-4 w-4 animate-spin" />Suggesting one from your file</span>}
        <Input id="k-title" value={draft.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} />
      </div>
      <TypeFields value={draft} manufacturers={[...new Set((articles ?? []).flatMap((a) => a.manufacturer ?? []))].sort()} onChange={set} />
      <div className="space-y-2">
        <Label>Text</Label>
        <ArticleEditor body={draft.body} onChange={(body, bodyText) => set({ body, bodyText })} />
      </div>
      <div className="space-y-2">
        <Label>Files</Label>
        {kept.length + added.length > 0 && (
          <ul className="divide-y divide-[var(--line)] rounded-lg border border-[var(--line)]">
            {kept.map((f) => fileRow(f.id, f.filename, () => { setKept((k) => k.filter((x) => x !== f)); setDropped((d) => [...d, f]); }))}
            {added.map((f, i) => fileRow(`new-${i}-${f.name}`, f.name, () => setAdded((a) => a.filter((x) => x !== f))))}
          </ul>
        )}
        <input ref={picker} type="file" multiple hidden onChange={(e) => { void attach([...(e.target.files ?? [])]); e.target.value = ''; }} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button type="button" variant="outline" size="sm" onClick={() => picker.current?.click()}><Paperclip />Attach Files</Button>
          <p className="text-sm text-[var(--content-muted-text)]">Or drop them here. PDF, Word, Excel, text and images can be searched. Up to 50 MB each.</p>
        </div>
      </div>
      <InlineError message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => navigate(back)}>Cancel</Button>
      </div>
    </form>
  );
}
