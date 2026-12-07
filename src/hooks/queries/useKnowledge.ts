import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useUser } from '@/auth';
import { useCurrentOrganization } from '@/hooks/queries/useOrganization';
import { hasAdminPermissions } from '@/utils/permissions';
import { addFiles, fetchArticle, fetchArticles, fileState, readInto, saveArticle, searchKnowledge, type ArticleDraft, type KnowledgeFile } from '@/services/knowledgeService';

/** The company, and whether this person can edit. `canEdit` is undefined until their role is known. */
export function useKnowledgeAccess() {
  const user = useUser();
  const { organization, role } = useCurrentOrganization(user?.id ?? '');
  return { orgId: organization?.id, canEdit: role ? hasAdminPermissions(role) : undefined };
}

export const useArticles = (orgId: string | undefined) =>
  useQuery({ queryKey: ['knowledge', orgId, 'list'], queryFn: () => fetchArticles(orgId!), enabled: !!orgId });

export const useArticle = (orgId: string | undefined, id: string | undefined) =>
  useQuery({
    queryKey: ['knowledge', orgId, 'article', id],
    queryFn: () => fetchArticle(orgId!, id!),
    enabled: !!orgId && !!id,
    // A file may be being read in someone else's browser.
    refetchInterval: (q) => (q.state.data?.files.some((f) => fileState(f) === 'reading') ? 3000 : false),
  });

export const useKnowledgeSearch = (orgId: string | undefined, query: string) =>
  useQuery({ queryKey: ['knowledge', orgId, 'search', query], queryFn: () => searchKnowledge(orgId!, query), enabled: !!orgId && !!query, placeholderData: keepPreviousData });

// Closing the tab stops a read, so the browser asks first.
let reading = 0;
const warn = (e: BeforeUnloadEvent) => e.preventDefault();

export function useKnowledgeWrites(orgId: string | undefined) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['knowledge', orgId] });

  /** Reads on after the page moves on; the file's row shows how it went. */
  const read = async (row: KnowledgeFile, file: File) => {
    if (!reading++) window.addEventListener('beforeunload', warn);
    try {
      await readInto(row, file);
    } finally {
      if (!--reading) window.removeEventListener('beforeunload', warn);
      refresh();
    }
  };

  const save = async (id: string | null, draft: ArticleDraft, files: File[]) => {
    if (!orgId) throw new Error('Your company is still loading. Try again in a moment.');
    const articleId = await saveArticle(orgId, id, draft);
    const { added, errors } = files.length ? await addFiles(orgId, articleId, files) : { added: [], errors: [] };
    // One at a time: several large PDFs at once can exhaust the tab.
    void (async () => { for (const a of added) await read(a.row, a.file); })();
    refresh();
    return { articleId, errors };
  };

  return { read, save, refresh };
}
