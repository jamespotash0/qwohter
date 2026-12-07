-- Knowledge access and search, run as real users inside a rolled-back transaction.
-- Local only: psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/scripts/verify_knowledge.sql
BEGIN;

CREATE TEMP TABLE t_ids (k text PRIMARY KEY, v uuid DEFAULT gen_random_uuid());
GRANT ALL ON t_ids TO authenticated;
INSERT INTO t_ids (k) VALUES ('admin'), ('member'), ('outsider'), ('org'), ('other_org'), ('article'), ('other_article'), ('file'), ('section'), ('other_section'), ('night');
CREATE FUNCTION pg_temp.id(key text) RETURNS uuid LANGUAGE sql AS $$ SELECT v FROM pg_temp.t_ids WHERE k = key $$;

INSERT INTO auth.users (id, email, aud, role) SELECT v, k || '-kb@example.test', 'authenticated', 'authenticated' FROM t_ids WHERE k IN ('admin', 'member', 'outsider');
INSERT INTO public.profiles (id, email) SELECT v, k || '-kb@example.test' FROM t_ids WHERE k IN ('admin', 'member', 'outsider') ON CONFLICT DO NOTHING;
INSERT INTO public.organizations (id, name) SELECT v, 'KB Test ' || k FROM t_ids WHERE k IN ('org', 'other_org');
INSERT INTO public.memberships (user_id, organization_id, role, status) VALUES
  (pg_temp.id('admin'), pg_temp.id('org'), 'Admin', 'Active'), (pg_temp.id('member'), pg_temp.id('org'), 'Member', 'Active'),
  (pg_temp.id('outsider'), pg_temp.id('other_org'), 'Admin', 'Active');

CREATE FUNCTION pg_temp.act_as(who text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  PERFORM set_config('role', 'postgres', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(who), 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
END $$;
CREATE FUNCTION pg_temp.refused(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n bigint := 0;
BEGIN
  BEGIN EXECUTE stmt; GET DIAGNOSTICS n = ROW_COUNT; EXCEPTION WHEN insufficient_privilege OR foreign_key_violation OR check_violation THEN RETURN; END;
  ASSERT n = 0, label || ': was allowed';
END $$;
CREATE FUNCTION pg_temp.hits(q text) RETURNS bigint LANGUAGE sql AS $$ SELECT count(*) FROM public.search_knowledge(pg_temp.id('org'), q) $$;

SELECT pg_temp.act_as('outsider');
INSERT INTO public.knowledge_articles (id, organization_id, type, title) VALUES (pg_temp.id('other_article'), pg_temp.id('other_org'), 'sop', 'Secret lift rates');

INSERT INTO public.knowledge_sections (id, organization_id, name) VALUES (pg_temp.id('other_section'), pg_temp.id('other_org'), 'Night work');

SELECT pg_temp.act_as('admin');
INSERT INTO public.knowledge_articles (id, organization_id, type, title, manufacturer, body_text)
  VALUES (pg_temp.id('article'), pg_temp.id('org'), 'spec', 'Model 2030 technical data', 'KWIK-WALL', 'Hinged in pairs');
INSERT INTO public.knowledge_files (id, organization_id, article_id, storage_path, filename, mime, size_bytes)
  VALUES (pg_temp.id('file'), pg_temp.id('org'), pg_temp.id('article'), pg_temp.id('org') || '/a.pdf', 'a.pdf', 'application/pdf', 10);
INSERT INTO public.knowledge_pages (organization_id, file_id, page, text)
  SELECT pg_temp.id('org'), pg_temp.id('file'), n, CASE n WHEN 5 THEN 'Acoustical ratings from 42 STC to 51 STC. Operable walls over 14''-6" high. Installation: 3/4" plywood, STC/NRC per ASTM E90-09, lbs/sq.ft.' ELSE 'Common warranty text' END FROM generate_series(1, 6) n;
INSERT INTO public.knowledge_files (organization_id, article_id, storage_path, filename, mime, size_bytes, status)
  VALUES (pg_temp.id('org'), pg_temp.id('article'), pg_temp.id('org') || '/d.dwg', 'Pocket_Detail.dwg', 'x', 10, 'unsupported');
SELECT pg_temp.refused('file on another company''s article', format('INSERT INTO public.knowledge_files (organization_id, article_id, storage_path, filename, mime, size_bytes) VALUES (%L, %L, %L, ''x'', ''x'', 1)', pg_temp.id('org'), pg_temp.id('other_article'), pg_temp.id('org') || '/x'));
SELECT pg_temp.refused('file path in another company''s folder', format('INSERT INTO public.knowledge_files (organization_id, article_id, storage_path, filename, mime, size_bytes) VALUES (%L, %L, %L, ''x'', ''x'', 1)', pg_temp.id('org'), pg_temp.id('article'), pg_temp.id('other_org') || '/x'));
INSERT INTO public.knowledge_sections (id, organization_id, name) VALUES (pg_temp.id('section'), pg_temp.id('org'), 'Night work');
INSERT INTO public.knowledge_articles (id, organization_id, type, title, section_id) VALUES (pg_temp.id('night'), pg_temp.id('org'), 'general', 'zebra crossing', pg_temp.id('section'));
SELECT pg_temp.refused('another company''s section', format('INSERT INTO public.knowledge_articles (organization_id, type, title, section_id) VALUES (%L, ''general'', ''x'', %L)', pg_temp.id('org'), pg_temp.id('other_section')));
SELECT pg_temp.refused('a spec in a company''s own section', format('UPDATE public.knowledge_articles SET section_id = %L WHERE id = %L', pg_temp.id('section'), pg_temp.id('article')));
DO $$ BEGIN
  INSERT INTO public.knowledge_sections (organization_id, name) VALUES (pg_temp.id('org'), ' night WORK');
  ASSERT false, 'two sections with one name';
EXCEPTION WHEN unique_violation THEN NULL; END $$;
SELECT pg_temp.refused('manufacturer on an SOP', format('INSERT INTO public.knowledge_articles (organization_id, type, title, manufacturer) VALUES (%L, ''sop'', ''x'', ''y'')', pg_temp.id('org')));
SELECT pg_temp.refused('writing to another company', format('INSERT INTO public.knowledge_articles (organization_id, type, title) VALUES (%L, ''sop'', ''x'')', pg_temp.id('other_org')));

SELECT pg_temp.act_as('member');
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM public.knowledge_articles) = 2, 'member sees only their company''s articles';
  ASSERT (SELECT count(*) FROM public.knowledge_sections) = 1, 'member sees only their company''s sections';
  ASSERT (SELECT page FROM public.search_knowledge(pg_temp.id('org'), 'STC 51') LIMIT 1) = 5, 'finds the page';
  ASSERT pg_temp.hits('acoust') = 1, 'half-typed word';
  ASSERT pg_temp.hits('14''') = 1, 'feet mark';
  ASSERT (SELECT file_id IS NULL FROM public.search_knowledge(pg_temp.id('org'), 'KWIK-WALL') LIMIT 1), 'hyphenated name, the article first';
  ASSERT pg_temp.hits('2030 hinged') = 1, 'title and text together';
  ASSERT pg_temp.hits('warranty') = 3, 'at most three pages per file';
  ASSERT (SELECT bool_and(pg_temp.hits(q) > 0) FROM unnest(ARRAY['acoustica', 'acoustical', 'operab', 'installati', 'installing', '14''-6"', '3/4', 'NRC', 'E90-09', 'sq ft', 'walls over the']) q),
    'found as typed: ' || (SELECT string_agg(q, ', ') FROM unnest(ARRAY['acoustica', 'acoustical', 'operab', 'installati', 'installing', '14''-6"', '3/4', 'NRC', 'E90-09', 'sq ft', 'walls over the']) q WHERE pg_temp.hits(q) = 0);
  ASSERT (SELECT page FROM public.search_knowledge(pg_temp.id('org'), '2030 STC 51') LIMIT 1) = 5, 'title and page together';
  ASSERT (SELECT page FROM public.search_knowledge(pg_temp.id('org'), 'kwik-wall STC') LIMIT 1) = 5, 'manufacturer and page together';
  ASSERT (SELECT filename FROM public.search_knowledge(pg_temp.id('org'), 'pocket detail') LIMIT 1) = 'Pocket_Detail.dwg', 'a file nobody can read, by name';
  ASSERT pg_temp.hits('2030 zebra') = 0, 'every word counts';
  ASSERT pg_temp.hits('') = 0 AND pg_temp.hits('  & | ! '':* ( ') = 0 AND pg_temp.hits('the') = 0, 'nothing to search for';
  ASSERT (SELECT count(*) FROM public.search_knowledge(pg_temp.id('other_org'), 'lift')) = 0, 'search stays in the company';
END $$;
SELECT pg_temp.refused('member adds', format('INSERT INTO public.knowledge_articles (organization_id, type, title) VALUES (%L, ''sop'', ''x'')', pg_temp.id('org')));
SELECT pg_temp.refused('member adds a section', format('INSERT INTO public.knowledge_sections (organization_id, name) VALUES (%L, ''x'')', pg_temp.id('org')));
SELECT pg_temp.refused('member deletes a section', 'DELETE FROM public.knowledge_sections');
SELECT pg_temp.refused('member edits', 'UPDATE public.knowledge_articles SET title = ''x''');
SELECT pg_temp.refused('member deletes', 'DELETE FROM public.knowledge_articles');
SELECT pg_temp.refused('member changes page text', 'UPDATE public.knowledge_pages SET text = ''x''');
SELECT pg_temp.refused('member uploads a file', format('INSERT INTO storage.objects (bucket_id, name) VALUES (''knowledge-files'', %L)', pg_temp.id('org') || '/x.pdf'));

SELECT pg_temp.act_as('admin');
INSERT INTO storage.objects (bucket_id, name) VALUES ('knowledge-files', pg_temp.id('org') || '/ok.pdf');
SELECT set_config('role', 'postgres', true);
INSERT INTO storage.objects (bucket_id, name) VALUES ('knowledge-files', 'not-a-company/x.pdf');
SELECT pg_temp.act_as('member');
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM storage.objects WHERE bucket_id = 'knowledge-files') = 1, 'member sees only their company''s files, whatever else is stored';
END $$;
SELECT pg_temp.act_as('outsider');
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.knowledge_pages), 'outsider sees no pages';
  ASSERT NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'knowledge-files'), 'outsider sees no files';
END $$;

SELECT set_config('role', 'postgres', true);
INSERT INTO public.proposal_ai_usage (organization_id, call, model, input_tokens, output_tokens, cost_usd) VALUES (pg_temp.id('org'), 'knowledge_transcribe', 'm', 1, 1, 5), (pg_temp.id('org'), 'chat', 'm', 1, 1, 1), (pg_temp.id('org'), NULL, 'm', 1, 1, 1);
DO $$ BEGIN
  ASSERT (SELECT cost_usd FROM public.proposal_ai_spend_monthly WHERE organization_id = pg_temp.id('org')) = 2, 'Knowledge spending is left out of the draft budget';
  DELETE FROM public.knowledge_sections WHERE id = pg_temp.id('section');
  ASSERT (SELECT section_id IS NULL FROM public.knowledge_articles WHERE id = pg_temp.id('night')), 'deleting a section keeps its articles';
  DELETE FROM public.knowledge_articles WHERE id = pg_temp.id('article');
  ASSERT NOT EXISTS (SELECT 1 FROM public.knowledge_pages WHERE organization_id = pg_temp.id('org')), 'deleting an article removes its pages';
END $$;

\echo 'Knowledge: all checks passed'
ROLLBACK;
