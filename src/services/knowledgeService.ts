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
export type KnowledgeArticle = Omit<Tables['knowledge_articles']['Row'], 'type' | 'body' | 'tsv' | 'preview'> & { type: ArticleType; body: JSONContent | null; files: KnowledgeFile[] };
export type ArticleListItem = Pick<KnowledgeArticle, 'id' | 'type' | 'title' | 'icon' | 'manufacturer' | 'section_id' | 'updated_at'> & { preview: string; files: number; thumb: string | null };
export interface KnowledgeSection { id: string; name: string }
export interface ArticleDraft { type: ArticleType; sectionId?: string | null; title: string; icon?: string | null; manufacturer: string | null; body: JSONContent | null; bodyText: string }
export type SearchHit = Omit<Database['public']['Functions']['search_knowledge']['Returns'][number], 'type'> & { type: ArticleType };

const BUCKET = 'knowledge-files';
export const MAX_BYTES = 50 * 1024 * 1024;
const BATCH = 50;
// foreign_key_violation: what this row belongs to was deleted.
const GONE = '23503';
const pictureOf = (f: Pick<KnowledgeFile, 'storage_path'>) => `${f.storage_path}.thumb.jpg`;
const STALLED_MS = 10 * 60_000;

export async function fetchArticles(orgId: string): Promise<ArticleListItem[]> {
  const { data, error } = await supabase.from('knowledge_articles').select('id, type, section_id, title, icon, manufacturer, preview, updated_at, files:knowledge_files(thumb_path, created_at)')
    .eq('organization_id', orgId).order('title').order('created_at', { referencedTable: 'knowledge_files' });
  if (error) throw error;
  const urls = await pictureUrls(data.flatMap((a) => a.files.find((f) => f.thumb_path)?.thumb_path ?? []));
  return data.map(({ files, ...a }) => ({
    ...a, type: a.type as ArticleType, preview: a.preview ?? '', files: files.length, thumb: urls.get(files.find((f) => f.thumb_path)?.thumb_path ?? '') ?? null,
  }));
}

/** Short-lived addresses for first-page pictures. A missing one only loses the picture. */
export async function pictureUrls(paths: string[]): Promise<Map<string, string>> {
  if (!paths.length) return new Map();
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
  return new Map((data ?? []).flatMap((u) => (u.path && u.signedUrl ? [[u.path, u.signedUrl] as const] : [])));
}

/** null: removed, or not this company's. */
export async function fetchArticle(orgId: string, id: string): Promise<KnowledgeArticle | null> {
  const { data, error } = await supabase.from('knowledge_articles')
    .select('id, organization_id, type, section_id, title, icon, manufacturer, body, body_text, created_by, created_at, updated_at, files:knowledge_files(*)')
    .eq('organization_id', orgId).eq('id', id).order('created_at', { referencedTable: 'knowledge_files' }).maybeSingle();
  if (error) throw error;
  return data && { ...data, type: data.type as ArticleType, body: data.body as JSONContent | null, files: data.files as KnowledgeFile[] };
}

/** Someone else saved this article first. */
export class ChangedElsewhere extends Error {
  constructor() { super('Someone else changed this article.'); }
}
/** Trying again can't help. */
export class SaveStopped extends Error {}

const rowOf = (d: ArticleDraft) => ({
  type: d.type, section_id: d.type === 'general' ? d.sectionId ?? null : null, title: d.title.trim() || 'Untitled', icon: d.icon ?? null, manufacturer: d.type === 'spec' && d.manufacturer?.trim() ? d.manufacturer.trim() : null,
  body: d.body as Json, body_text: d.bodyText,
});
// Postgres returns a document's keys in its own order.
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sorted(x)])) : v);
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/**
 * Saves an article and returns its version. The caller chooses the id, so creating it again after a lost answer can't make a second one.
 * `opened` is the version the edit started from: someone else's save since then is never overwritten.
 * `tried` is a draft whose answer was lost: if that's what is there, it was this person's own save.
 */
export async function saveArticle(orgId: string, id: string, d: ArticleDraft, { create, opened, tried }: { create?: boolean; opened?: string; tried?: ArticleDraft }): Promise<string> {
  if (create) {
    const { data, error } = await supabase.from('knowledge_articles').insert({ id, organization_id: orgId, ...rowOf(d) }).select('updated_at').single();
    if (!error) return data.updated_at;
    if (error.code === GONE && d.sectionId) return saveArticle(orgId, id, { ...d, sectionId: null }, { create });
    if (error.code !== '23505') throw new Error(error.message);
  }
  let q = supabase.from('knowledge_articles').update(rowOf(d)).eq('organization_id', orgId).eq('id', id);
  if (opened) q = q.eq('updated_at', opened);
  const { data, error } = await q.select('updated_at').maybeSingle();
  // Its section was deleted meanwhile, and that moves articles to General.
  if (error?.code === GONE && d.sectionId) return saveArticle(orgId, id, { ...d, sectionId: null }, { ...(opened ? { opened } : {}), ...(tried ? { tried } : {}) });
  if (error) throw new Error(error.message);
  if (data) return data.updated_at;
  const now = await supabase.from('knowledge_articles').select('type, section_id, title, icon, manufacturer, body, updated_at').eq('organization_id', orgId).eq('id', id).maybeSingle();
  if (now.error) throw new Error(now.error.message);
  if (!now.data) throw new SaveStopped('This article was removed while you were editing. Copy your text if you still need it.');
  // The version matched, so it was the permission that didn't.
  if (!opened || now.data.updated_at === opened) throw new SaveStopped('You can no longer edit this article. Copy your text if you still need it.');
  if (tried) {
    const { updated_at, ...there } = now.data;
    const mine = rowOf(tried);
    if (Object.entries(there).every(([k, v]) => same(v, mine[k as keyof typeof there]))) return saveArticle(orgId, id, d, { opened: updated_at });
  }
  throw new ChangedElsewhere();
}

export async function fetchSections(orgId: string): Promise<KnowledgeSection[]> {
  const { data, error } = await supabase.from('knowledge_sections').select('id, name').eq('organization_id', orgId).order('created_at');
  if (error) throw error;
  return data;
}

const BUILT_IN = ['sops', 'manufacturer specs', 'general'];
const taken = (name: string) => new Error(`You already have a section called ${name}.`);

export async function createSection(orgId: string, typed: string): Promise<KnowledgeSection> {
  const name = typed.trim();
  if (BUILT_IN.includes(name.toLowerCase())) throw taken(name);
  const { data, error } = await supabase.from('knowledge_sections').insert({ organization_id: orgId, name }).select('id, name').single();
  if (error) throw error.code === '23505' ? taken(name) : new Error(error.message);
  return data;
}

export async function renameSection(id: string, typed: string): Promise<void> {
  const name = typed.trim();
  if (BUILT_IN.includes(name.toLowerCase())) throw taken(name);
  const { error } = await supabase.from('knowledge_sections').update({ name }).eq('id', id);
  if (error) throw error.code === '23505' ? taken(name) : new Error(error.message);
}

/** Its articles move to General. */
export async function deleteSection(id: string): Promise<void> {
  const { error } = await supabase.from('knowledge_sections').delete().eq('id', id);
  if (error) throw new Error(error.message);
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
  await supabase.storage.from(BUCKET).remove([file.storage_path, pictureOf(file)]);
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
    if (error) throw error.code === GONE ? new StopReading() : new Error(error.message);
  };
  try {
    await set('reading');
    await addPicture(row, file).catch((e) => console.warn('No picture for this file', e));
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

/** Pictures the first page for cards. Optional: a file without one still works. */
async function addPicture(row: KnowledgeFile, file: File): Promise<void> {
  if (row.thumb_path) return;
  const { firstPageJpeg } = await import('@/lib/knowledge/pdf');
  const picture = await firstPageJpeg(file);
  if (!picture) return;
  const path = pictureOf(row);
  const up = await supabase.storage.from(BUCKET).upload(path, picture, { contentType: 'image/jpeg' });
  // Already there: an earlier try stored it but couldn't say so.
  if (up.error && !/exists/i.test(up.error.message)) throw up.error;
  const { data, error } = await supabase.from('knowledge_files').update({ thumb_path: path }).eq('id', row.id).select('id');
  if (error) throw error;
  // Removed while this was uploading.
  if (!data.length) await supabase.storage.from(BUCKET).remove([path]);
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
