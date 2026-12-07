/**
 * One Knowledge article, read and edited on the same page. Changes save as they're made, except an AI draft, which waits for Keep.
 * Whatever couldn't be saved when the page closed is waiting when it opens again.
 * ?file= and ?page= open a file at a page, so search results and links can point there.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { Editor, JSONContent } from '@tiptap/react';
import { MoreHorizontal, Paperclip, Sparkles, Trash2 } from 'lucide-react';
import type { ArticleType } from '@shared/knowledge/read.ts';
import { InlineError } from '@/components/common/InlineError';
import { IconPicker, ArticleIcon } from '@/components/features/knowledge/ArticleIcon';
import { ArticleProperties } from '@/components/features/knowledge/ArticleProperties';
import { message, typeOf, TYPES } from '@/components/features/knowledge/articleTypes';
import { Ask, type Question } from '@/components/features/knowledge/Ask';
import { FileList } from '@/components/features/knowledge/FileList';
import { FileViewer } from '@/components/features/knowledge/FileViewer';
import { useKnowledgeFrame } from '@/components/features/knowledge/KnowledgeLayout';
import { ArticleText } from '@/components/features/knowledge/RichText';
import { WriteWithAi } from '@/components/features/knowledge/WriteWithAi';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useArticle, useArticles, useKnowledgeAccess, useKnowledgeWrites, useSections } from '@/hooks/queries/useKnowledge';
import { createAutosave, type Autosave, type SaveState } from '@/lib/knowledge/autosave';
import { fromMarkdown, survives, toMarkdown } from '@/lib/knowledge/markdown';
import { unsaved, type Unsaved } from '@/lib/knowledge/unsaved';
import { deleteArticle, removeFile, saveArticle, suggestArticle, type ArticleDraft, type KnowledgeArticle as Article, type WrittenArticle } from '@/services/knowledgeService';

const muted = 'text-sm text-[var(--content-muted-text)]';
const UNTITLED = 'Untitled';

export default function KnowledgeArticle() {
  const { articleId = 'new' } = useParams();
  const location = useLocation();
  // A new article gets its address on its first save. It's the same page, so it must not start over.
  const born = useRef({ id: '', key: '' });
  const key = born.current.id === articleId ? born.current.key : articleId === 'new' ? `new-${location.key}` : articleId;
  const onBorn = useCallback((id: string) => { born.current = { id, key }; }, [key]);
  return <Page key={key} articleId={articleId === 'new' ? undefined : articleId} onBorn={onBorn} />;
}

function Page({ articleId, onBorn }: { articleId: string | undefined; onBorn: (id: string) => void }) {
  const { orgId, canEdit } = useKnowledgeAccess();
  const [params] = useSearchParams();
  const { data, error, isFetchedAfterMount } = useArticle(orgId, articleId);
  const [isNew] = useState(!articleId);
  // Editing starts from a fresh copy, and then keeps it: a refresh or someone's delete must not take away what's being typed.
  const [opened, setOpened] = useState<{ article: Article | null; n: number } | null>(isNew ? { article: null, n: 0 } : null);
  useEffect(() => { if (data && isFetchedAfterMount) setOpened((o) => o ?? { article: data, n: 0 }); }, [data, isFetchedAfterMount]);
  const reopen = useCallback((article: Article) => setOpened((o) => ({ article, n: (o?.n ?? 0) + 1 })), []);

  if (isNew && canEdit === false) return <Navigate to="/knowledge" replace />;
  if (!opened && data === null) {
    return (
      <div className="px-4 py-24 text-center">
        <p className="text-sm font-medium text-[var(--content-header-text)]">This article was removed</p>
        <p className={muted}>It may have been deleted since the link was made. <Link to="/knowledge" className="underline">All articles</Link></p>
      </div>
    );
  }
  if (!opened || !orgId || canEdit === undefined) return <div className="p-8">{error ? <InlineError message={`Couldn't load this article. ${message(error)}`} /> : <p className={muted}>Loading…</p>}</div>;
  // Where Add was pressed.
  const section = params.get('section');
  const type = TYPES.find((t) => t.type === params.get('type'))?.type ?? (section ? 'general' : null);
  return <Sheet key={opened.n} orgId={orgId} canEdit={canEdit} start={opened.article} live={data ?? null} newType={type} newSection={section} onBorn={onBorn} onReopen={reopen} />;
}

interface SheetProps { orgId: string; canEdit: boolean; start: Article | null; live: Article | null; newType: ArticleType | null; newSection: string | null; onBorn: (id: string) => void; onReopen: (a: Article) => void }

function Sheet({ orgId, canEdit, start, live, newType, newSection, onBorn, onReopen }: SheetProps) {
  const navigate = useNavigate();
  const frame = useKnowledgeFrame();
  const [params, setParams] = useSearchParams();
  const { attach, refresh } = useKnowledgeWrites(orgId);
  const { data: articles } = useArticles(orgId);
  const { data: sections } = useSections(orgId);
  const shelf = `${orgId}/${start?.id ?? 'new'}`;
  const [back] = useState(() => unsaved.get(shelf));
  const [draft, setDraft] = useState<ArticleDraft>(() => back?.draft ?? {
    title: start && start.title !== UNTITLED ? start.title : '', type: start?.type ?? newType ?? 'general', sectionId: start ? start.section_id : newSection, icon: start?.icon ?? null, manufacturer: start?.manufacturer ?? null, body: start?.body ?? null, bodyText: start?.body_text ?? '',
  });
  const now = useRef(draft);
  // Chosen here, so a first save that has to be repeated can't make two articles.
  const [id] = useState(() => start?.id ?? back?.id ?? crypto.randomUUID());
  const created = useRef(!!start || !!back?.created);
  const [state, setState] = useState<SaveState>({ kind: 'saved' });
  const [editor, setEditor] = useState<Editor | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const [writing, setWriting] = useState(false);
  const [thinking, setThinking] = useState(false);
  // What the article was before an AI draft that hasn't been kept yet.
  const [before, setBeforeState] = useState<ArticleDraft | null>(back?.before ?? null);
  const [rough, setRough] = useState(false);
  // The same as a ref, set by hand: the editor can redraw the page before `before` has changed.
  const undecided = useRef(back?.before ?? null);
  const setBefore = (d: ArticleDraft | null) => { undecided.current = d; setBeforeState(d); };
  const picker = useRef<HTMLInputElement>(null);
  // What the person typed or chose wins over anything suggested.
  const mine = useRef({ title: !!draft.title, type: !!start || !!newType });

  const here = useRef(true);
  const left = useRef<Unsaved | null>(null);
  const auto = useRef<Autosave<ArticleDraft> | null>(null);
  auto.current ??= createAutosave<ArticleDraft>({
    version: back ? back.version : start?.updated_at,
    ...(back && !back.before ? { tried: back.draft } : {}),
    onState: (s) => {
      if (!here.current) { if (s.kind === 'saved' && left.current) unsaved.clear(shelf, left.current); return; }
      setState(s);
      // Fetches theirs, so there's something to choose.
      if (s.kind === 'conflict') void refresh();
    },
    save: async (d, version, tried) => {
      const saved = await saveArticle(orgId, id, d, { ...(created.current ? {} : { create: true }), ...(version ? { opened: version } : {}), ...(tried ? { tried } : {}) });
      if (!created.current) {
        created.current = true;
        onBorn(id);
        // Still on this page: give it its own address.
        if (here.current) navigate(`/knowledge/${id}`, { replace: true });
      }
      void refresh();
      return saved;
    },
  });

  const show = (d: Partial<ArticleDraft>) => { now.current = { ...now.current, ...d }; setDraft(now.current); };
  const set = (d: Partial<ArticleDraft>) => { show(d); if (!undecided.current) auto.current!.change(now.current); };
  const suggestion = (s: { title: string; type: ArticleType; manufacturer?: string | null }): Partial<ArticleDraft> =>
    ({ ...(mine.current.title ? {} : { title: s.title }), ...(mine.current.type ? {} : { type: s.type, sectionId: null, manufacturer: s.manufacturer ?? null }) });

  // Leaving saves the last words. What can't be saved, or is an AI draft nobody decided on, waits for the page to open again.
  useEffect(() => {
    const a = auto.current!;
    here.current = true;
    const u = left.current ?? back;
    if (u) {
      if (u.auto !== a) u.auto.stop();
      unsaved.clear(shelf);
      toast.dismiss(shelf);
      if (!u.before) a.change(now.current);
      left.current = null;
    }
    const warn = (e: BeforeUnloadEvent) => { if (a.pending() || undecided.current) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      here.current = false;
      if (!a.pending() && !undecided.current) return;
      const kept: Unsaved = { id, created: created.current, draft: now.current, before: undecided.current, version: a.version(), auto: a };
      left.current = kept;
      unsaved.keep(shelf, kept);
      void a.flush().then(() => {
        kept.version = a.version();
        kept.created = created.current;
        if (!kept.before && !a.pending()) { unsaved.clear(shelf, kept); return; }
        if (unsaved.get(shelf) !== kept) return;
        toast(kept.before ? `The AI's draft of “${kept.draft.title || UNTITLED}” is waiting for you to keep or discard it.` : `Your last changes to “${kept.draft.title || UNTITLED}” aren't saved yet.`,
          { id: shelf, duration: 15_000, action: { label: 'Open', onClick: () => navigate(`/knowledge/${start ? id : 'new'}`) } });
      });
    };
    // Once per page: everything it reads is a ref or fixed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Someone else saved while nothing was being changed here: show theirs.
  useEffect(() => {
    const version = auto.current!.version();
    if (live && version && live.updated_at > version && !auto.current!.pending() && !undecided.current && !writing) onReopen(live);
  }, [live, onReopen, writing]);

  // The chat takes the list's place while it's open.
  const setTaken = frame?.setTaken;
  useEffect(() => { setTaken?.(writing); return () => setTaken?.(false); }, [writing, setTaken]);

  const keep = () => { setBefore(null); auto.current!.change(now.current); };
  const discard = () => {
    const old = before!;
    editor?.commands.setContent(old.body ?? '', { emitUpdate: false });
    setBefore(null);
    show(old);
  };
  const showDraft = (a: WrittenArticle) => {
    if (!editor) return;
    if (!undecided.current) { setRough(!survives(editor.state.doc)); setBefore(now.current); }
    editor.commands.setContent(fromMarkdown(editor.schema, a.markdown), { emitUpdate: true });
    show(suggestion(a));
  };

  async function addFiles(files: File[]) {
    if (!files.length || uploading || !canEdit) return;
    setUploading(true);
    setProblem(null);
    try {
      // Files need an article to belong to. Never the AI's draft: that isn't anyone's yet.
      if (!created.current) { auto.current!.change(undecided.current ?? now.current); await auto.current!.flush(); }
      if (!created.current) throw new Error("The article couldn't be saved, so the files weren't added. Try again.");
      const wantsName = !mine.current.title && !now.current.title.trim();
      const naming = wantsName ? suggestArticle(orgId, files[0]!) : null;
      const errors = await attach(id, files);
      if (errors.length) setProblem(errors.join(' '));
      if (naming) { const s = await naming; if (!now.current.title.trim()) set(suggestion(s)); }
    } catch (e) {
      setProblem(message(e));
    } finally {
      setUploading(false);
    }
  }

  const files = live?.files ?? start?.files ?? [];
  const open = files.find((f) => f.id === params.get('file'));
  const sectionName = sections?.find((x) => x.id === draft.sectionId)?.name ?? typeOf(draft.type).section;
  const makers = [...new Set((articles ?? []).flatMap((a) => a.manufacturer ?? []))].sort();
  const startWriting = () => { mine.current.type = mine.current.type || draft.type !== 'general' || !!draft.sectionId; setWriting(true); };

  return (
    <div className="min-h-full" onDragOver={(e) => { if (canEdit && e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
      onDrop={(e) => { if (canEdit && e.dataTransfer.files.length) { e.preventDefault(); void addFiles([...e.dataTransfer.files]); } }}>
      <div className="sticky top-0 z-20 flex h-12 items-center gap-2 bg-[var(--content-bg)] px-4 text-sm">
        <nav aria-label="Where you are" className="flex min-w-0 flex-1 items-center gap-2 text-[var(--content-muted-text)]">
          <Link to="/knowledge" className="hover:text-[var(--content-header-text)]">Knowledge</Link><span aria-hidden>/</span>
          <span className="hidden max-w-40 truncate sm:inline">{sectionName}</span><span aria-hidden className="hidden sm:inline">/</span>
          <ArticleIcon icon={draft.icon ?? null} type={draft.type} /><span className="truncate text-[var(--content-header-text)]">{draft.title || UNTITLED}</span>
        </nav>
        {canEdit && (
          <>
            <span role="status" className="whitespace-nowrap text-[var(--content-muted-text)]">{before ? 'Not saved' : { saved: created.current ? 'Saved' : '', unsaved: 'Saving…', saving: 'Saving…', conflict: 'Not saved', failed: 'Not saved', stopped: 'Not saved' }[state.kind]}</span>
            {/* A manufacturer's limits come from its own documents. */}
            {draft.type !== 'spec' && !writing && <Button variant="ghost" size="sm" className="px-2" onClick={startWriting}><Sparkles /><span className="hidden sm:inline">Write with AI</span></Button>}
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-9 w-9" aria-label="More"><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => picker.current?.click()}><Paperclip className="mr-2 h-4 w-4" />Attach files</DropdownMenuItem>
                {live && <DropdownMenuItem onSelect={() => setQuestion({
                  title: 'Delete this article?', text: `“${live.title}”${files.length ? ' and its files' : ''} will be deleted for everyone. This can't be undone.`, yes: 'Delete', no: 'Cancel',
                  onYes: () => void deleteArticle(live).then(() => { navigate('/knowledge', { replace: true }); void refresh(); }, (e) => setProblem(message(e))),
                })}><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </div>

      {before && (
        <div className="sticky top-12 z-20 flex items-center justify-center gap-2 bg-[var(--accent-cream)] px-4 py-2 text-sm text-[var(--content-header-text)]">
          <span className="mr-2">This is the AI's draft. {rough ? 'Some of your formatting may have changed, so check it before you keep it.' : 'Change what you like, then keep it.'}</span>
          <Button size="sm" className="h-8" disabled={thinking} onClick={keep}>Keep</Button><Button size="sm" variant="outline" className="h-8" disabled={thinking} onClick={discard}>Discard</Button>
        </div>
      )}
      {state.kind === 'conflict' && (
        <div role="alert" className="sticky top-12 z-20 flex flex-wrap items-center justify-center gap-2 bg-[var(--accent-cream)] px-4 py-2 text-sm text-[var(--content-header-text)]">
          <span className="mr-2">Someone else changed this article while you were typing.</span>
          <Button size="sm" variant="outline" className="h-8" disabled={!live || live.updated_at === auto.current.version()} onClick={() => { if (live) { auto.current!.stop(); onReopen(live); } }}>Use Theirs</Button>
          <Button size="sm" variant="outline" className="h-8" onClick={() => void auto.current!.overwrite()}>Keep Mine</Button>
        </div>
      )}

      <article className="mx-auto max-w-3xl px-4 pt-8 md:px-14">
        {canEdit ? <IconPicker icon={draft.icon ?? null} type={draft.type} onPick={(icon) => set({ icon })} /> : <ArticleIcon icon={draft.icon ?? null} type={draft.type} size="lg" />}
        {canEdit ? (
          <textarea aria-label="Title" rows={1} value={draft.title} placeholder={UNTITLED} maxLength={200} autoFocus={!start}
            onChange={(e) => { const title = e.target.value.replace(/\n/g, ' '); mine.current.title = !!title.trim(); set({ title }); }}
            onKeyDown={(e) => { if ((e.key === 'Enter' && !e.nativeEvent.isComposing) || e.key === 'ArrowDown') { e.preventDefault(); editor?.commands.setTextSelection(0); editor?.view.focus(); } }}
            className="mt-2 block w-full resize-none bg-transparent text-4xl font-bold leading-tight tracking-tight text-[var(--content-header-text)] outline-none [field-sizing:content] placeholder:text-[var(--content-muted-text)] placeholder:opacity-50" />
        ) : <h1 className="mt-2 break-words text-4xl font-bold leading-tight tracking-tight text-[var(--content-header-text)]">{draft.title || UNTITLED}</h1>}
        <ArticleProperties orgId={orgId} sectionName={sectionName} value={{ ...draft, sectionId: draft.sectionId ?? null }} updatedAt={live?.updated_at ?? start?.updated_at} canEdit={canEdit} makers={makers} onChange={(v) => { mine.current.type = true; set(v); }} />
        {state.kind === 'failed' && <InlineError className="mb-4" message={`${/fetch|network|load failed/i.test(state.message) ? "You're offline, or the connection dropped." : `Couldn't save: ${state.message}`} Your changes are still here, and it keeps trying.`} />}
        {state.kind === 'stopped' && <InlineError className="mb-4" message={state.message} />}
        <InlineError message={problem} className="mb-4" />
        {(files.length > 0 || uploading) && (
          <div className="mb-8">
            {files.length > 0 && <FileList files={files} canEdit={canEdit} onOpen={(f) => setParams({ file: f.id, page: '1' })}
              onRemove={(f) => setQuestion({ title: 'Remove this file?', text: `${f.filename} will be deleted from the article for everyone.`, yes: 'Remove', no: 'Cancel', onYes: () => void removeFile(f).then(refresh, (e) => setProblem(message(e))) })} />}
            {uploading && <p role="status" className={`${muted} mt-2`}>Uploading…</p>}
          </div>
        )}
        {params.get('file') && live && !open && <p className={`${muted} mb-4`}>The file this link points to was removed.</p>}
        <ArticleText body={back ? back.draft.body : start?.body ?? null} editable={canEdit && !thinking} onReady={setEditor}
          {...(canEdit ? { onChange: (body: JSONContent | null, bodyText: string) => set({ body, bodyText }), actions: { attach: () => picker.current?.click(), ...(draft.type !== 'spec' ? { write: startWriting } : {}) } } : {})} />
        <input ref={picker} type="file" multiple hidden onChange={(e) => { void addFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
      </article>

      {writing && frame?.side && createPortal(
        <WriteWithAi orgId={orgId} thinking={thinking} onThinking={setThinking} onDraft={showDraft} onClose={() => setWriting(false)} current={() => ({ title: now.current.title, markdown: editor ? toMarkdown(editor.state.doc) : '' })} />, frame.side)}
      {open && <FileViewer key={open.id} file={open} page={Math.max(1, Number(params.get('page')) || 1)} onPage={(n) => setParams({ file: open.id, page: String(n) }, { replace: true })} onClose={() => setParams({}, { replace: true })} />}
      <Ask question={question} onClose={() => setQuestion(null)} />
    </div>
  );
}
