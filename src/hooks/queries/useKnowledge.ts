import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useUser } from '@/auth';
import { useCurrentOrganization } from '@/hooks/queries/useOrganization';
import { hasAdminPermissions } from '@/utils/permissions';
import { addFiles, fetchArticle, fetchArticles, fetchSections, fileState, readInto, saveArticle, searchKnowledge, touchFile, type ArticleDraft, type KnowledgeFile } from '@/services/knowledgeService';

/** The company, and whether this person can edit. `canEdit` is undefined until their role is known. */
export function useKnowledgeAccess() {
  const user = useUser();
  const { organization, role } = useCurrentOrganization(user?.id ?? '');
  return { orgId: organization?.id, canEdit: role ? hasAdminPermissions(role) : undefined };
}

export const useArticles = (orgId: string | undefined) =>
  useQuery({ queryKey: ['knowledge', orgId, 'list'], queryFn: () => fetchArticles(orgId!), enabled: !!orgId });

export const useSections = (orgId: string | undefined) =>
  useQuery({ queryKey: ['knowledge', orgId, 'sections'], queryFn: () => fetchSections(orgId!), enabled: !!orgId });

export const useArticle = (orgId: string | undefined, id: string | undefined) =>
  useQuery({
    queryKey: ['knowledge', orgId, 'article', id],
    queryFn: () => fetchArticle(orgId!, id!),
    enabled: !!orgId && !!id,
    // Editing waits for a fresh copy, so there must always be one coming.
    refetchOnMount: 'always',
    // A file may be being read in someone else's browser.
    refetchInterval: (q) => (q.state.data?.files.some((f) => fileState(f) === 'reading') ? 3000 : false),
  });

export const useKnowledgeSearch = (orgId: string | undefined, query: string) =>
  useQuery({ queryKey: ['knowledge', orgId, 'search', query], queryFn: () => searchKnowledge(orgId!, query), enabled: !!orgId && !!query, placeholderData: keepPreviousData });

// One file at a time for the whole tab: several large PDFs at once can exhaust it.
let queue: Promise<void> = Promise.resolve();
// Closing the tab stops a read, so the browser asks first.
let reading = 0;
const warn = (e: BeforeUnloadEvent) => e.preventDefault();
const BEAT_MS = 2 * 60_000;

export function useKnowledgeWrites(orgId: string | undefined) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['knowledge', orgId] });

  /** Reads on after the page moves on; the file's row shows how it went. */
  const read = async (row: KnowledgeFile, file: File) => {
    if (!reading++) window.addEventListener('beforeunload', warn);
    const beat = setInterval(() => void touchFile(row.id), BEAT_MS);
    try {
      await (queue = queue.then(() => readInto(row, file)));
    } finally {
      clearInterval(beat);
      if (!--reading) window.removeEventListener('beforeunload', warn);
      void refresh();
    }
  };

  /** Stores files on an article and starts reading them. Returns what didn't upload. */
  const attach = async (articleId: string, files: File[]) => {
    const { added, errors } = await addFiles(orgId!, articleId, files);
    for (const a of added) void read(a.row, a.file);
    await refresh();
    return errors;
  };

  /** An article with its file, for dropped files. The same id again only adds what's missing. */
  const save = async (id: string, draft: ArticleDraft, files: File[]) => {
    await saveArticle(orgId!, id, draft, { create: true });
    return attach(id, files);
  };

  return { read, attach, save, refresh };
}
