/** Add or edit a Knowledge article: title, type, text and files, by hand or with the AI. Nothing changes until Save. */

import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import type { Editor } from '@tiptap/react';
import { ArrowLeft, Loader2, Paperclip, Sparkles, X } from 'lucide-react';
import { InlineError } from '@/components/common/InlineError';
import { PageContent } from '@/components/common/layout';
import { message } from '@/components/features/knowledge/articleTypes';
import { ArticleEditor } from '@/components/features/knowledge/RichText';
import { TypeFields } from '@/components/features/knowledge/TypeFields';
import { WriteWithAi } from '@/components/features/knowledge/WriteWithAi';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useArticle, useArticles, useKnowledgeAccess, useKnowledgeWrites } from '@/hooks/queries/useKnowledge';
import { fromMarkdown, toMarkdown } from '@/lib/knowledge/markdown';
import { cn } from '@/lib/utils';
import { removeFile, suggestArticle, type ArticleDraft, type KnowledgeArticle, type KnowledgeFile, type WrittenArticle } from '@/services/knowledgeService';

export default function KnowledgeEdit() {
  const { articleId } = useParams();
  // A new page per article, so one's text never shows in another.
  return <Page key={articleId ?? 'new'} articleId={articleId} />;
}

function Page({ articleId }: { articleId: string | undefined }) {
  const { orgId, canEdit } = useKnowledgeAccess();
  const { data, error, isFetchedAfterMount } = useArticle(orgId, articleId);
  // Once open, the form keeps what it opened with: a refresh or someone's delete must not take away what's being typed.
  const [opened, setOpened] = useState<KnowledgeArticle | null>(null);
  // Not from the cache, which may be minutes old.
  useEffect(() => { if (data && isFetchedAfterMount) setOpened((o) => o ?? data); }, [data, isFetchedAfterMount]);

  const back = articleId ? `/knowledge/${articleId}` : '/knowledge';
  if (canEdit === false) return <Navigate to={back} replace />;
  // Removed before it opened: the article page says so.
  if (articleId && data === null && !opened) return <Navigate to={back} replace />;
  return (
    <PageContent>
      <div>
        {orgId && canEdit && (!articleId || opened)
          ? <Form orgId={orgId} article={opened} back={back} />
          : error ? <InlineError message={`Couldn't load this article. ${message(error)}`} /> : <p className="text-sm text-[var(--content-muted-text)]">Loading…</p>}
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
  const [kept, setKept] = useState<KnowledgeFile[]>(article?.files ?? []);
  const [dropped, setDropped] = useState<KnowledgeFile[]>([]);
  const [added, setAdded] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [naming, setNaming] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [writing, setWriting] = useState(false);
  const [thinking, setThinking] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  // What the person typed or chose wins over anything suggested, even while the AI is thinking.
  const mine = useRef({ title: !!article, type: !!article });
  const set = (d: Partial<ArticleDraft>) => { setDraft((x) => ({ ...x, ...d })); setDirty(true); };
  const suggest = (s: Pick<ArticleDraft, 'title' | 'type'> & { manufacturer?: string | null }) =>
    set({ ...(mine.current.title ? {} : { title: s.title }), ...(mine.current.type ? {} : { type: s.type, manufacturer: s.manufacturer ?? null }) });

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function attach(files: File[]) {
    if (!files.length || saving) return;
    setAdded((a) => [...a, ...files]);
    setDirty(true);
    if (mine.current.title || draft.title.trim() || naming) return;
    setNaming(true);
    suggest(await suggestArticle(orgId, files[0]!));
    setNaming(false);
  }

  function showDraft(a: WrittenArticle) {
    if (!editor) return;
    editor.commands.setContent(fromMarkdown(editor.schema, a.markdown), { emitUpdate: true });
    suggest(a);
  }

  async function submit() {
    if (!draft.title.trim()) { setError('Give the article a title.'); return; }
    setSaving(true);
    setError(null);
    try {
      const { articleId, errors } = await save(article?.id ?? null, draft, added, article?.updated_at);
      for (const f of dropped) await removeFile(f).catch((e) => errors.push(`${f.filename} wasn't removed: ${message(e)}`));
      void refresh();
      navigate(`/knowledge/${articleId}`, { replace: true, state: errors.length ? { errors } : null });
    } catch (e) {
      setError(message(e));
      setSaving(false);
    }
  }
  const side = writing && draft.type !== 'spec';
  const leave = () => (dirty ? setLeaving(true) : navigate(back));

  const fileRow = (key: string, name: string, onRemove: () => void) => (
    <li key={key} className="flex items-center gap-2 py-1 pl-4 pr-1 text-sm">
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label={`Remove ${name}`} onClick={() => { onRemove(); setDirty(true); }}><X /></Button>
    </li>
  );

  return (
    <>
      <button type="button" disabled={saving} onClick={leave} className="mb-4 inline-flex items-center gap-2 text-sm text-[var(--content-muted-text)] hover:text-[var(--content-header-text)]"><ArrowLeft className="h-4 w-4" />{article ? 'Article' : 'Knowledge'}</button>
      <h1 className="mb-8 text-2xl font-semibold tracking-tight text-[var(--content-header-text)]">{article ? 'Edit Article' : 'Add Article'}</h1>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
        onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void attach([...e.dataTransfer.files]); } }}>
        {/* Off while saving: a change made during a long upload would be lost. */}
        <fieldset disabled={saving} className={cn('min-w-0 space-y-6', !side && 'max-w-4xl')}>
          <div className="space-y-2">
            <Label htmlFor="k-title">Title</Label>
            {naming && <span className="ml-2 inline-flex items-center gap-2 text-sm text-[var(--content-muted-text)]"><Loader2 className="h-4 w-4 animate-spin" />Suggesting one from your file</span>}
            <Input id="k-title" value={draft.title} maxLength={200} onChange={(e) => { mine.current.title = !!e.target.value.trim(); set({ title: e.target.value }); }} />
          </div>
          <TypeFields value={draft} manufacturers={[...new Set((articles ?? []).flatMap((a) => a.manufacturer ?? []))].sort()} onChange={(v) => { mine.current.type = true; set(v); }} />
          <div className="space-y-2">
            <div className="flex min-h-9 items-center justify-between gap-4">
              <Label>Text</Label>
              {/* A manufacturer's limits come from its own documents. */}
              {draft.type !== 'spec' && !writing && <Button type="button" variant="outline" size="sm" onClick={() => setWriting(true)}><Sparkles />Write with AI</Button>}
            </div>
            {/* Chat on the left, the article on the right, as in the proposal editor. */}
            <div className={cn('space-y-4', side && 'lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0')}>
              {side && (
                <WriteWithAi orgId={orgId} thinking={thinking} onThinking={setThinking} onDraft={showDraft} current={() => ({ title: draft.title, markdown: editor ? toMarkdown(editor.state.doc) : '' })} />
              )}
              <ArticleEditor body={article?.body ?? null} onReady={setEditor} locked={saving || thinking} onChange={(body, bodyText) => set({ body, bodyText })} />
            </div>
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
            <Button type="submit" size="sm" disabled={thinking}>{saving ? 'Saving…' : 'Save'}</Button>
            <Button type="button" variant="outline" size="sm" onClick={leave}>Cancel</Button>
          </div>
        </fieldset>
      </form>
      <AlertDialog open={leaving} onOpenChange={setLeaving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
            <AlertDialogDescription>Your changes to this article will be lost.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Keep Editing</AlertDialogCancel><AlertDialogAction onClick={() => navigate(back)}>Leave</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
