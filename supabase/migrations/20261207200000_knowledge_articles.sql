-- Knowledge articles: text and files a company quotes from, searchable to the page.
-- See docs/superpowers/specs/2026-12-07-knowledge-help-center-design.md.

CREATE TABLE IF NOT EXISTS public.knowledge_articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('sop', 'spec', 'general')),
  title text NOT NULL CHECK (btrim(title) <> ''),
  manufacturer text,
  -- The editor's document, and its plain text for search.
  body jsonb,
  body_text text NOT NULL DEFAULT '',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  tsv tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', title || ' ' || coalesce(manufacturer, '')), 'A') || to_tsvector('english', left(body_text, 200000))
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
  tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', left(text, 200000))) STORED,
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

-- Every word is a prefix, so results appear while typing. Splitting on punctuation keeps 14' and KWIK-WALL from being query syntax.
-- Runs as the caller: RLS decides what it can see.
CREATE OR REPLACE FUNCTION public.search_knowledge(p_organization_id uuid, p_query text)
RETURNS TABLE (article_id uuid, title text, type text, file_id uuid, filename text, page integer, label text, snippet text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH q AS (
    SELECT to_tsquery('english', string_agg(w || ':*', ' & ')) AS query
    FROM regexp_split_to_table(lower(left(p_query, 200)), '[^[:alnum:]]+') AS w WHERE w <> ''
  ), hits AS (
    SELECT a.id, a.title, a.type, NULL::uuid AS file_id, NULL::text AS filename, NULL::integer AS page, NULL::text AS label,
           a.body_text AS body, ts_rank(a.tsv, q.query) + 1 AS rank, 1 AS n
    FROM knowledge_articles a, q WHERE a.organization_id = p_organization_id AND a.tsv @@ q.query
    UNION ALL
    SELECT a.id, a.title, a.type, f.id, f.filename, p.page, p.label, p.text, ts_rank(p.tsv, q.query),
           row_number() OVER (PARTITION BY f.id ORDER BY ts_rank(p.tsv, q.query) DESC, p.page)
    FROM q, knowledge_pages p JOIN knowledge_files f ON f.id = p.file_id JOIN knowledge_articles a ON a.id = f.article_id
    WHERE p.organization_id = p_organization_id AND p.tsv @@ q.query
  ), best AS (
    -- One long spec book shouldn't fill the list.
    SELECT * FROM hits WHERE n <= 3 ORDER BY rank DESC, title, page LIMIT 20
  )
  SELECT b.id, b.title, b.type, b.file_id, b.filename, b.page, b.label,
         ts_headline('english', left(b.body, 20000), q.query, 'StartSel="", StopSel="", MaxWords=24, MinWords=12')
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
