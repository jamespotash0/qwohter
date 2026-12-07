-- Knowledge articles: text and files a company quotes from, searchable to the page.
-- See docs/superpowers/specs/2026-12-07-knowledge-help-center-design.md.

-- Punctuation becomes spaces here and in search_knowledge, so 14'-6", 3/4 and STC/NRC are found as typed.
-- Whole words too, not only their stems: "acoustica" starts "acoustical" but not "acoust".
CREATE OR REPLACE FUNCTION public.knowledge_tsv(t text) RETURNS tsvector LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT to_tsvector('english'::regconfig, w) || to_tsvector('simple'::regconfig, w) FROM (SELECT regexp_replace(left(t, 200000), '[^[:alnum:]]+', ' ', 'g') AS w) x
$$;

CREATE TABLE IF NOT EXISTS public.knowledge_articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('sop', 'spec', 'general')),
  title text NOT NULL CHECK (btrim(title) <> ''),
  manufacturer text,
  -- An emoji; null shows the type's own icon.
  icon text CHECK (char_length(icon) <= 16),
  -- The editor's document, and its plain text for search.
  body jsonb,
  body_text text NOT NULL DEFAULT '',
  preview text GENERATED ALWAYS AS (left(body_text, 280)) STORED,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  tsv tsvector GENERATED ALWAYS AS (
    setweight(public.knowledge_tsv(title || ' ' || coalesce(manufacturer, '')), 'A') || public.knowledge_tsv(body_text)
  ) STORED,
  CONSTRAINT knowledge_articles_manufacturer_on_spec CHECK (manufacturer IS NULL OR type = 'spec'),
  CONSTRAINT knowledge_articles_id_org_key UNIQUE (id, organization_id)
);
CREATE INDEX IF NOT EXISTS knowledge_articles_org_idx ON public.knowledge_articles (organization_id, type, title);

CREATE TABLE IF NOT EXISTS public.knowledge_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  article_id uuid NOT NULL,
  storage_path text NOT NULL UNIQUE,
  filename text NOT NULL,
  mime text NOT NULL,
  size_bytes bigint NOT NULL,
  -- A small picture of the first page, beside the file.
  thumb_path text CHECK (thumb_path = storage_path || '.thumb.jpg'),
  -- The browser reads the file; updated_at moves with each batch, so a stalled read can be told apart.
  status text NOT NULL DEFAULT 'reading' CHECK (status IN ('reading', 'ready', 'unsupported', 'failed')),
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_files_own_folder CHECK (split_part(storage_path, '/', 1) = organization_id::text),
  CONSTRAINT knowledge_files_id_org_key UNIQUE (id, organization_id),
  FOREIGN KEY (article_id, organization_id) REFERENCES public.knowledge_articles(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS knowledge_files_article_idx ON public.knowledge_files (article_id, created_at);

CREATE TABLE IF NOT EXISTS public.knowledge_pages (
  file_id uuid NOT NULL,
  page integer NOT NULL CHECK (page > 0),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  -- A spreadsheet's sheet name.
  label text,
  text text NOT NULL,
  tsv tsvector GENERATED ALWAYS AS (public.knowledge_tsv(coalesce(label, '') || ' ' || text)) STORED,
  PRIMARY KEY (file_id, page),
  FOREIGN KEY (file_id, organization_id) REFERENCES public.knowledge_files(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS knowledge_pages_org_idx ON public.knowledge_pages (organization_id);
CREATE INDEX IF NOT EXISTS knowledge_pages_tsv_idx ON public.knowledge_pages USING gin (tsv);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['knowledge_articles', 'knowledge_files'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS set_%1$s_updated_at ON public.%1$s', t);
    EXECUTE format('CREATE TRIGGER set_%1$s_updated_at BEFORE UPDATE ON public.%1$s FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['knowledge_articles', 'knowledge_files', 'knowledge_pages'] LOOP
    EXECUTE format('ALTER TABLE public.%1$s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Members can view %1$s" ON public.%1$s', t);
    EXECUTE format('CREATE POLICY "Members can view %1$s" ON public.%1$s FOR SELECT TO authenticated USING (public.is_active_member((SELECT auth.uid()), organization_id))', t);
    EXECUTE format('DROP POLICY IF EXISTS "Admins can manage %1$s" ON public.%1$s', t);
    EXECUTE format('CREATE POLICY "Admins can manage %1$s" ON public.%1$s FOR ALL TO authenticated USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY[''Owner''::text, ''Admin''::text])) WITH CHECK (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY[''Owner''::text, ''Admin''::text]))', t);
  END LOOP;
END $$;

-- Every word is a prefix, so results appear while typing. All words must match, across the article's title, the file's name and the page;
-- a page must have at least one itself. Runs as the caller: RLS decides what it can see.
CREATE OR REPLACE FUNCTION public.search_knowledge(p_organization_id uuid, p_query text)
RETURNS TABLE (article_id uuid, title text, type text, file_id uuid, filename text, page integer, label text, snippet text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH words AS (
    -- Words like "the" have no english form; they would only rule pages out.
    SELECT '(' || (to_tsquery('english', w || ':*') || to_tsquery('simple', w || ':*'))::text || ')' AS word
    FROM regexp_split_to_table(lower(left(p_query, 200)), '[^[:alnum:]]+') AS w WHERE w <> '' AND numnode(to_tsquery('english', w)) > 0
  ), q AS (
    SELECT string_agg(word, ' & ')::tsquery AS every, string_agg(word, ' | ')::tsquery AS any_word FROM words
  ), pages AS (
    SELECT a.id, a.title, a.type, f.id AS file_id, f.filename, p.page, p.label, p.text AS body,
           ts_rank(p.tsv, q.any_word) + (p.tsv @@ q.every)::int * 0.5 AS rank
    FROM q, knowledge_pages p JOIN knowledge_files f ON f.id = p.file_id JOIN knowledge_articles a ON a.id = f.article_id
    WHERE p.organization_id = p_organization_id AND p.tsv @@ q.any_word AND (p.tsv || a.tsv || knowledge_tsv(f.filename)) @@ q.every
  ), hits AS (
    SELECT a.id, a.title, a.type, NULL::uuid AS file_id, NULL::text AS filename, NULL::integer AS page, NULL::text AS label,
           a.body_text AS body, ts_rank(a.tsv, q.every) + 2 AS rank, 1 AS n
    FROM knowledge_articles a, q WHERE a.organization_id = p_organization_id AND a.tsv @@ q.every
    UNION ALL
    SELECT pages.*, row_number() OVER (PARTITION BY pages.file_id ORDER BY pages.rank DESC, pages.page) FROM pages
    UNION ALL
    -- By name, for files that can't be read.
    SELECT a.id, a.title, a.type, f.id, f.filename, 1, NULL, '', 0.1, 1
    FROM q, knowledge_files f JOIN knowledge_articles a ON a.id = f.article_id
    WHERE f.organization_id = p_organization_id AND knowledge_tsv(f.filename) @@ q.any_word AND (a.tsv || knowledge_tsv(f.filename)) @@ q.every
      AND NOT EXISTS (SELECT 1 FROM pages WHERE pages.file_id = f.id)
  ), best AS (
    -- One long spec book shouldn't fill the list.
    SELECT * FROM hits WHERE n <= 3 ORDER BY rank DESC, title, page LIMIT 20
  )
  SELECT b.id, b.title, b.type, b.file_id, b.filename, b.page, b.label,
         ts_headline('english', left(b.body, 20000), q.any_word, 'StartSel="", StopSel="", MaxWords=24, MinWords=12')
  FROM best b, q ORDER BY b.rank DESC, b.title, b.page
$$;
REVOKE ALL ON FUNCTION public.search_knowledge(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_knowledge(uuid, text) TO authenticated, service_role;

-- Reading a large spec book must not move proposal drafts to the cheaper model.
CREATE OR REPLACE VIEW public.proposal_ai_spend_monthly
WITH (security_invoker = true) AS
SELECT organization_id, date_trunc('month', created_at) AS month, sum(cost_usd) AS cost_usd
FROM public.proposal_ai_usage
WHERE coalesce(call, '') NOT LIKE 'knowledge\_%'
GROUP BY organization_id, date_trunc('month', created_at);

-- Writing an article with the AI shows in AI Activity.
ALTER TABLE public.ai_prompts DROP CONSTRAINT IF EXISTS ai_prompts_surface_check;
ALTER TABLE public.ai_prompts ADD CONSTRAINT ai_prompts_surface_check CHECK (surface IN ('dashboard', 'proposal_style', 'document', 'knowledge'));

-- Files: {organization_id}/{article_id}/{uuid}-{filename}
INSERT INTO storage.buckets (id, name, public, file_size_limit) VALUES ('knowledge-files', 'knowledge-files', false, 52428800)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Members can view knowledge files" ON storage.objects;
CREATE POLICY "Members can view knowledge files" ON storage.objects FOR SELECT TO authenticated
  -- Compared as text: casting a folder name that isn't a uuid would fail everyone's reads.
  USING (bucket_id = 'knowledge-files' AND (storage.foldername(name))[1] IN
    (SELECT m.organization_id::text FROM public.memberships m WHERE m.user_id = (SELECT auth.uid()) AND m.status = 'Active'));
DROP POLICY IF EXISTS "Admins can upload knowledge files" ON storage.objects;
CREATE POLICY "Admins can upload knowledge files" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'knowledge-files' AND public.is_org_folder_admin((SELECT auth.uid()), (storage.foldername(name))[1]));
DROP POLICY IF EXISTS "Admins can delete knowledge files" ON storage.objects;
CREATE POLICY "Admins can delete knowledge files" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'knowledge-files' AND public.is_org_folder_admin((SELECT auth.uid()), (storage.foldername(name))[1]));
