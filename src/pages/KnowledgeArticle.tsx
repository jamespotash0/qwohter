/** One Knowledge article. ?file= and ?page= open a file at a page, so search results and links can point there. */

import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react';
import { InlineError } from '@/components/common/InlineError';
import { PageContent } from '@/components/common/layout';
import { message, typeLabel } from '@/components/features/knowledge/articleTypes';
import { FileList } from '@/components/features/knowledge/FileList';
import { FileViewer } from '@/components/features/knowledge/FileViewer';
import { ArticleText } from '@/components/features/knowledge/RichText';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useArticle, useKnowledgeAccess, useKnowledgeWrites } from '@/hooks/queries/useKnowledge';
import { deleteArticle } from '@/services/knowledgeService';

const muted = 'text-sm text-[var(--content-muted-text)]';

export default function KnowledgeArticle() {
  const { articleId } = useParams();
  const { orgId, canEdit } = useKnowledgeAccess();
  const { data: article, error } = useArticle(orgId, articleId);
  const { refresh } = useKnowledgeWrites(orgId);
  const navigate = useNavigate();
  // Files that didn't upload when the article was saved.
  const notSaved = (useLocation().state as { errors?: string[] } | null)?.errors ?? [];
  const [params, setParams] = useSearchParams();
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const open = article?.files.find((f) => f.id === params.get('file'));

  async function remove() {
    try {
      await deleteArticle(article!);
      navigate('/knowledge', { replace: true });
      refresh();
    } catch (e) {
      setProblem(message(e));
    }
  }

  return (
    <PageContent>
      <div className="max-w-4xl">
        <Link to="/knowledge" className="mb-4 inline-flex items-center gap-2 text-sm text-[var(--content-muted-text)] hover:text-[var(--content-header-text)]"><ArrowLeft className="h-4 w-4" />Knowledge</Link>
        {error && <InlineError message={`Couldn't load this article. ${message(error)}`} />}
        {article === undefined && !error && <p className={muted}>Loading…</p>}
        {article === null && (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-[var(--content-header-text)]">This article was removed</p>
            <p className={muted}>It may have been deleted since the link was made.</p>
          </div>
        )}
        {article && (
          <article>
            <header className="mb-8 flex flex-wrap items-start gap-4">
              <div className="min-w-0 flex-1 basis-64">
                <h1 className="break-words text-2xl font-semibold tracking-tight text-[var(--content-header-text)]">{article.title}</h1>
                <p className={`${muted} mt-1`}>
                  {[typeLabel(article.type), article.manufacturer, `Updated ${new Date(article.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`].filter(Boolean).join(' · ')}
                </p>
              </div>
              {canEdit && (
                <div className="flex gap-2">
                  <Button asChild variant="outline" size="sm"><Link to={`/knowledge/${article.id}/edit`}><Pencil />Edit</Link></Button>
                  <Button variant="ghost" size="sm" onClick={() => setAsking(true)}><Trash2 />Delete</Button>
                </div>
              )}
            </header>
            <InlineError message={problem} className="mb-4" />
            {notSaved.length > 0 && <InlineError message={`The article was saved, but some files weren't. ${notSaved.join(' ')}`} className="mb-4" />}
            {article.body && <div className="mb-8"><ArticleText body={article.body} /></div>}
            {article.files.length > 0 && <FileList files={article.files} canEdit={!!canEdit} onOpen={(f) => setParams({ file: f.id, page: '1' })} />}
            {params.get('file') && !open && <p className={`${muted} mt-4`}>The file this link points to was removed.</p>}
            {!article.body && !article.files.length && <p className={muted}>This article is empty.</p>}
          </article>
        )}
      </div>
      {open && <FileViewer key={open.id} file={open} page={Math.max(1, Number(params.get('page')) || 1)} onPage={(n) => setParams({ file: open.id, page: String(n) }, { replace: true })} onClose={() => setParams({}, { replace: true })} />}
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this article?</AlertDialogTitle>
            <AlertDialogDescription>“{article?.title}”{article?.files.length ? ' and its files' : ''} will be deleted for everyone. This can't be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={remove}>Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContent>
  );
}
