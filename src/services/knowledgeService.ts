/** Knowledge articles: their text, files, searchable pages, and search. RLS lets Owners and Admins write and members read. */

import type { JSONContent } from '@tiptap/react';
import { supabase } from '@/integrations/supabase/client';
import type { Database, Json } from '@/integrations/supabase/types';
import { functionError } from '@/lib/functionError';
import { readPages } from '@/lib/knowledge/readFile';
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

export async function saveArticle(orgId: string, id: string | null, d: ArticleDraft): Promise<string> {
  const row = {
    type: d.type, title: d.title.trim(), manufacturer: d.type === 'spec' && d.manufacturer?.trim() ? d.manufacturer.trim() : null,
    body: d.body as Json, body_text: d.bodyText,
  };
  const { data, error } = id
    ? await supabase.from('knowledge_articles').update(row).eq('organization_id', orgId).eq('id', id).select('id').maybeSingle()
    : await supabase.from('knowledge_articles').insert({ organization_id: orgId, ...row }).select('id').single();
  if (error) throw error;
  if (!data) throw new Error('This article was removed, or you can no longer edit it.');
  return data.id;
}

export async function deleteArticle(article: KnowledgeArticle): Promise<void> {
  const { data, error } = await supabase.from('knowledge_articles').delete().eq('id', article.id).select('id');
  if (error) throw error;
  if (!data.length) throw new Error('This article was already removed, or you can no longer edit it.');
  if (article.files.length) await supabase.storage.from(BUCKET).remove(article.files.map((f) => f.storage_path));
}

export async function removeFile(file: KnowledgeFile): Promise<void> {
  const { error } = await supabase.from('knowledge_files').delete().eq('id', file.id);
  if (error) throw error;
  await supabase.storage.from(BUCKET).remove([file.storage_path]);
}

/** Stores the files. One that fails doesn't stop the rest. Reading them is readInto. */
export async function addFiles(orgId: string, articleId: string, files: File[]): Promise<{ added: { row: KnowledgeFile; file: File }[]; errors: string[] }> {
  const added: { row: KnowledgeFile; file: File }[] = [];
  const errors: string[] = [];
  for (const file of files) {
    if (file.size > MAX_BYTES) { errors.push(`${file.name} is over 50 MB.`); continue; }
    if (!file.size) { errors.push(`${file.name} is empty.`); continue; }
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

/** Reads the file here and saves its pages. Never throws: the outcome is the file's status. */
export async function readInto(row: KnowledgeFile, file: File): Promise<void> {
  const set = async (status: FileStatus, error: string | null = null) => {
    const r = await supabase.from('knowledge_files').update({ status, error }).eq('id', row.id);
    if (r.error) throw new Error(r.error.message);
  };
  try {
    await set('reading');
    const read = await readPages(file, async (image) => {
      const text = await transcribe(row.organization_id, image);
      // Moves updated_at, so a long scan doesn't look stalled.
      await set('reading');
      return text;
    });
    if (!read) return await set('unsupported');
    const old = await supabase.from('knowledge_pages').delete().eq('file_id', row.id);
    if (old.error) throw new Error(old.error.message);
    for (let i = 0; i < read.pages.length; i += BATCH) {
      const { error } = await supabase.from('knowledge_pages')
        .insert(read.pages.slice(i, i + BATCH).map((p) => ({ ...p, file_id: row.id, organization_id: row.organization_id })));
      if (error) throw new Error(error.message);
    }
    await set(read.problem ? 'failed' : 'ready', read.problem);
  } catch (e) {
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
    const text = (await readPages(file, firstScan, 3))?.pages.slice(0, 3).map((p) => p.text).join('\n') ?? '';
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
