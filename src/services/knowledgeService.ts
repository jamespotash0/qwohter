/** Knowledge articles: their text, files, searchable pages, and search. RLS lets Owners and Admins write and members read. */

import type { JSONContent } from '@tiptap/react';
import { supabase } from '@/integrations/supabase/client';
import type { Database, Json } from '@/integrations/supabase/types';
import { functionError } from '@/lib/functionError';
import { clean, readPages, StopReading } from '@/lib/knowledge/readFile';
import { parseSuggestion, type ArticleType, type Suggestion } from '@shared/knowledge/read.ts';

type Tables = Database['public']['Tables'];
export type FileStatus = 'reading' | 'ready' | 'unsupported' | 'failed';
export type KnowledgeFile = Omit<Tables['knowledge_files']['Row'], 'status'> & { status: FileStatus };
export type KnowledgeArticle = Omit<Tables['knowledge_articles']['Row'], 'type' | 'body' | 'tsv'> & { type: ArticleType; body: JSONContent | null; files: KnowledgeFile[] };
export type ArticleListItem = Pick<KnowledgeArticle, 'id' | 'type' | 'title' | 'manufacturer' | 'updated_at'> & { files: number };
export interface ArticleDraft { type: ArticleType; title: string; manufacturer: string | null; body: JSONContent | null; bodyText: string }
export type SearchHit = Omit<Database['public']['Functions']['search_knowledge']['Returns'][number], 'type'> & { type: ArticleType };

const BUCKET = 'knowledge-files';
export const MAX_BYTES = 50 * 1024 * 1024;
const BATCH = 50;
const STALLED_MS = 10 * 60_000;

export async function fetchArticles(orgId: string): Promise<ArticleListItem[]> {
  const { data, error } = await supabase.from('knowledge_articles').select('id, type, title, manufacturer, updated_at, knowledge_files(count)')
    .eq('organization_id', orgId).order('title');
  if (error) throw error;
  return data.map(({ knowledge_files, ...a }) => ({ ...a, type: a.type as ArticleType, files: knowledge_files[0]?.count ?? 0 }));
}

/** null: removed, or not this company's. */
export async function fetchArticle(orgId: string, id: string): Promise<KnowledgeArticle | null> {
  const { data, error } = await supabase.from('knowledge_articles')
    .select('id, organization_id, type, title, manufacturer, body, body_text, created_by, created_at, updated_at, files:knowledge_files(*)')
    .eq('organization_id', orgId).eq('id', id).order('created_at', { referencedTable: 'knowledge_files' }).maybeSingle();
  if (error) throw error;
  return data && { ...data, type: data.type as ArticleType, body: data.body as JSONContent | null, files: data.files as KnowledgeFile[] };
}

/** `opened` is the updated_at the edit started from: someone else's save since then is never overwritten. */
export async function saveArticle(orgId: string, id: string | null, d: ArticleDraft, opened?: string): Promise<string> {
  const row = {
    type: d.type, title: d.title.trim(), manufacturer: d.type === 'spec' && d.manufacturer?.trim() ? d.manufacturer.trim() : null,
    body: d.body as Json, body_text: d.bodyText,
  };
  if (!id) {
    const { data, error } = await supabase.from('knowledge_articles').insert({ organization_id: orgId, ...row }).select('id').single();
    if (error) throw error;
    return data.id;
  }
  let q = supabase.from('knowledge_articles').update(row).eq('organization_id', orgId).eq('id', id);
  if (opened) q = q.eq('updated_at', opened);
  const { data, error } = await q.select('id').maybeSingle();
  if (error) throw error;
  if (data) return data.id;
  const still = await supabase.from('knowledge_articles').select('id').eq('id', id).maybeSingle();
  if (still.error) throw still.error;
  throw new Error(still.data
    ? 'Someone else changed this article while you were editing, so your version was not saved. Copy what you need, then open the article again.'
    : 'This article was removed while you were editing. Copy your text if you still need it.');
}

export async function deleteArticle(article: KnowledgeArticle): Promise<void> {
  // From storage, not the page: someone may have added a file since it loaded.
  const folder = `${article.organization_id}/${article.id}`;
  const stored = await supabase.storage.from(BUCKET).list(folder, { limit: 1000 });
  const { data, error } = await supabase.from('knowledge_articles').delete().eq('id', article.id).select('id');
  if (error) throw error;
  if (!data.length) throw new Error('This article was already removed, or you can no longer edit it.');
  if (stored.data?.length) await supabase.storage.from(BUCKET).remove(stored.data.map((f) => `${folder}/${f.name}`));
}

export async function removeFile(file: KnowledgeFile): Promise<void> {
  const { error } = await supabase.from('knowledge_files').delete().eq('id', file.id);
  if (error) throw error;
  await supabase.storage.from(BUCKET).remove([file.storage_path]);
}

/** Why a file can never be stored, or null. */
export const fileProblem = (file: File) => (file.size > MAX_BYTES ? `${file.name} is over 50 MB.` : !file.size ? `${file.name} is empty.` : null);

/** Stores the files. One that fails doesn't stop the rest. Reading them is readInto. */
export async function addFiles(orgId: string, articleId: string, files: File[]): Promise<{ added: { row: KnowledgeFile; file: File }[]; errors: string[] }> {
  const added: { row: KnowledgeFile; file: File }[] = [];
  const errors: string[] = [];
  for (const file of files) {
    const problem = fileProblem(file);
    if (problem) { errors.push(problem); continue; }
    const path = `${orgId}/${articleId}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, '_').slice(-100)}`;
    const mime = file.type || 'application/octet-stream';
    const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: mime });
    if (up.error) { errors.push(`${file.name}: ${up.error.message}`); continue; }
    const { data, error } = await supabase.from('knowledge_files')
      .insert({ organization_id: orgId, article_id: articleId, storage_path: path, filename: file.name, mime, size_bytes: file.size }).select('*').single();
    if (error) {
      await supabase.storage.from(BUCKET).remove([path]);
      errors.push(`${file.name}: ${error.message}`);
      continue;
    }
    added.push({ row: data as KnowledgeFile, file });
  }
  return { added, errors };
}

export type FileState = FileStatus | 'stalled';
/** Reading happens in someone's browser, so a read that stopped moving had its tab closed. */
export const fileState = (f: KnowledgeFile, now = Date.now()): FileState =>
  f.status === 'reading' && now - Date.parse(f.updated_at) > STALLED_MS ? 'stalled' : f.status;

/** Says the file is still waiting or being read, so it doesn't look stalled. */
export async function touchFile(id: string): Promise<void> {
  await supabase.from('knowledge_files').update({ status: 'reading' }).eq('id', id).eq('status', 'reading');
}

const FILE_GONE = '23503'; // foreign_key_violation: the file's row was deleted

/** Reads the file here and saves its pages. Never throws: the outcome is the file's status. */
export async function readInto(row: KnowledgeFile, file: File): Promise<void> {
  const set = async (status: FileStatus, error: string | null = null) => {
    const r = await supabase.from('knowledge_files').update({ status, error }).eq('id', row.id).select('id');
    if (r.error) throw new Error(r.error.message);
    if (!r.data.length) throw new StopReading();
  };
  // Upsert: someone may have pressed Retry on a read that is still going.
  const keep = async (pages: { page: number; label: string | null; text: string }[]) => {
    const { error } = await supabase.from('knowledge_pages').upsert(pages.map((p) => ({ ...p, file_id: row.id, organization_id: row.organization_id })));
    if (error) throw error.code === FILE_GONE ? new StopReading() : new Error(error.message);
  };
  try {
    await set('reading');
    const saved = new Map((await fetchPages(row.id)).map((p) => [p.page, p.text]));
    const read = await readPages(file, async (image, page) => {
      const text = clean(await transcribe(row.organization_id, image));
      // Saved now: a closed tab shouldn't lose pages already paid for.
      if (text) await keep([{ page, label: null, text }]);
      return text;
    }, { saved });
    if (!read) return await set('unsupported');
    for (let i = 0; i < read.pages.length; i += BATCH) await keep(read.pages.slice(i, i + BATCH));
    // Only a complete read may remove pages.
    if (!read.problem) {
      const { error } = await supabase.from('knowledge_pages').delete().eq('file_id', row.id).not('page', 'in', `(${read.pages.map((p) => p.page).join(',') || 0})`);
      if (error) throw new Error(error.message);
    }
    await set(read.problem ? 'failed' : 'ready', read.problem);
  } catch (e) {
    if (e instanceof StopReading) return;
    await set('failed', e instanceof Error ? e.message : 'This file could not be read.').catch((x) => console.error('Knowledge file status not saved', x));
  }
}

/** A file's saved text, for showing files the browser can't draw. */
export async function fetchPages(fileId: string): Promise<{ page: number; label: string | null; text: string }[]> {
  const { data, error } = await supabase.from('knowledge_pages').select('page, label, text').eq('file_id', fileId).order('page');
  if (error) throw error;
  return data;
}

export async function downloadFile(row: KnowledgeFile): Promise<File> {
  const { data, error } = await supabase.storage.from(BUCKET).download(row.storage_path);
  if (error) throw error;
  return new File([data], row.filename, { type: row.mime });
}

async function transcribe(organizationId: string, image: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('knowledge-read', { body: { organizationId, image } });
  if (error) throw new Error(await functionError(error));
  return (data as { text: string }).text;
}

/** A title, type and manufacturer for a dropped file. Falls back to the file name, so adding works without the AI. */
export async function suggestArticle(organizationId: string, file: File): Promise<Suggestion> {
  try {
    // A scan's first page usually names it. A failed one still leaves the file name to go on.
    let scans = 0;
    const firstScan = async (image: string) => (scans++ ? '' : transcribe(organizationId, image).catch(() => ''));
    const text = (await readPages(file, firstScan, { first: 3 }))?.pages.slice(0, 3).map((p) => p.text).join('\n') ?? '';
    const { data, error } = await supabase.functions.invoke('knowledge-read', { body: { organizationId, filename: file.name, text: text.slice(0, 6000) } });
    if (error) throw error;
    return data as Suggestion;
  } catch {
    return parseSuggestion(null, file.name);
  }
}

export async function searchKnowledge(orgId: string, query: string): Promise<SearchHit[]> {
  const { data, error } = await supabase.rpc('search_knowledge', { p_organization_id: orgId, p_query: query });
  if (error) throw error;
  return data as SearchHit[];
}

export interface WrittenArticle { title: string; type: 'sop' | 'general'; markdown: string }
export interface WriteTurn { reply: string; article: WrittenArticle | null; links: { label: string; href: string }[] }

/** One turn of Write with AI. `article` is the new draft, or null when the AI only asked or answered. */
export async function writeArticle(organizationId: string, article: { title: string; markdown: string }, history: { role: 'user' | 'assistant'; content: string }[], message: string): Promise<WriteTurn> {
  const { data, error } = await supabase.functions.invoke('knowledge-write', { body: { organizationId, article, history, message } });
  if (error) throw new Error(await functionError(error));
  return data as WriteTurn;
}
