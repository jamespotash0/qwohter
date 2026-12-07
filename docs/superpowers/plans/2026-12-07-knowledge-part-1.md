# Knowledge Part 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. James said to build, so this runs natively without a plan review.

**Goal:** A help center: articles with text and files, searchable to the page.

**Architecture:** The browser reads each file into per-page text (pdf.js, mammoth, SheetJS) and saves it; Postgres full-text search finds it. One small edge function covers what needs AI: suggesting a title and type, and transcribing scanned pages.

**Tech Stack:** React 19, React Query, Tiptap, pdf.js, Supabase, Claude Haiku 5.5.

**Spec:** `docs/superpowers/specs/2026-12-07-knowledge-help-center-design.md` (part 1 only)

## Global Constraints

- Types: `sop`, `spec`, `general`. Manufacturer only on `spec`.
- Owners and Admins write; active members read. Enforced by RLS and storage policies.
- 50 MB and 500 pages per file; 1,000 transcribed pages per company a month.
- Knowledge AI calls are logged to `proposal_ai_usage` with `call` starting `knowledge_` and left out of `proposal_ai_spend_monthly`.
- Local database only. The migration is applied with `psql` and not recorded, so the other worktree's `migration up` still works.
- 8pt spacing, 14px body text, files under 500 lines. No commits until James asks.

## Review Focus

1. PDF text with NUL characters: Postgres rejects them, so strip them (Task 2).
2. The tab closes while a file is being read: the file offers Retry instead of "Reading" forever (Task 3).
3. A half-typed search, or punctuation such as `14'` or `KWIK-WALL`: still finds results and never errors (Task 1).
4. One bad file among several: the article and the other files still save (Task 3).
5. The AI is unavailable: the title falls back to the file name and saving still works (Task 4).

### Task 1: Database
**Files:** `supabase/migrations/20261207200000_knowledge_articles.sql`, `supabase/scripts/verify_knowledge.sql`
**Produces:** `knowledge_articles`, `knowledge_files`, `knowledge_pages`, bucket `knowledge-files`, `search_knowledge(p_organization_id uuid, p_query text)`.
- [ ] Verify script first, in a rolled-back transaction: member reads but can't write; another company sees nothing, including through search; a file can't point at another company's article; prefix, `14'` and `KWIK-WALL` searches; empty search returns nothing; spend view ignores `knowledge_` calls.
- [ ] Write the migration, run it twice, see the script pass.

### Task 2: Reading files
**Files:** `src/lib/knowledge/readFile.ts`, `src/test/knowledge/readFile.test.ts`
**Produces:** `readPages(file: File, transcribe: (jpegBase64: string) => Promise<string>): Promise<Page[] | null>` with `Page = { page: number; label: string | null; text: string }`; `null` means the type isn't readable.
- [ ] Tests: NUL stripped; one page per sheet; unknown type gives `null`; image goes to `transcribe`.

### Task 3: Service and hooks
**Files:** `src/services/knowledgeService.ts`, `src/hooks/queries/useKnowledge.ts`, `src/test/knowledge/service.test.ts`, `src/integrations/supabase/types.ts`
- [ ] Tests: `fileState` (reading, stalled after 10 minutes, ready, unsupported, failed) and one failed upload not stopping the rest.

### Task 4: AI help
**Files:** `supabase/functions/knowledge-read/index.ts`, `supabase/functions/_shared/knowledge/read.ts`, `src/test/knowledge/suggest.test.ts`, `supabase/config.toml`
- [ ] Tests: bad type or blank title rejected; manufacturer dropped unless `spec`; file name fallback.

### Task 5: Screens
**Files:** `src/pages/Knowledge.tsx`, `KnowledgeArticle.tsx`, `KnowledgeEdit.tsx`, `KnowledgeStyle.tsx`; `src/components/features/knowledge/*`; router; links to Proposal Style
- [ ] Home with search and **Add article**, article page, editor, dropped files, PDF page viewer.
- [ ] Headless browser check with the Kwik-Wall 2030 spec: upload, search "STC 51", open at the right page, phone width, dark mode.

### Task 6: Docs and whole check
- [ ] `KNOWLEDGE.md`, `DATABASE.md`, `EDGE_FUNCTIONS.md`, `LOCAL_DEV.md`, `DEPLOY_BID_QUOTING.md`. Full tests, lint, build.
