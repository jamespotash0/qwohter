-- A company's own sections in Knowledge, beside SOPs, Manufacturer specs and General.
CREATE TABLE IF NOT EXISTS public.knowledge_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 60),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_sections_id_org_key UNIQUE (id, organization_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS knowledge_sections_name_key ON public.knowledge_sections (organization_id, lower(btrim(name)));

ALTER TABLE public.knowledge_articles ADD COLUMN IF NOT EXISTS section_id uuid;
ALTER TABLE public.knowledge_articles DROP CONSTRAINT IF EXISTS knowledge_articles_section_fkey;
-- Deleting a section leaves its articles in General.
ALTER TABLE public.knowledge_articles ADD CONSTRAINT knowledge_articles_section_fkey
  FOREIGN KEY (section_id, organization_id) REFERENCES public.knowledge_sections(id, organization_id) ON DELETE SET NULL (section_id);
ALTER TABLE public.knowledge_articles DROP CONSTRAINT IF EXISTS knowledge_articles_section_on_general;
-- SOPs and specs are treated specially, so they stay in their own sections.
ALTER TABLE public.knowledge_articles ADD CONSTRAINT knowledge_articles_section_on_general CHECK (section_id IS NULL OR type = 'general');
CREATE INDEX IF NOT EXISTS knowledge_articles_section_idx ON public.knowledge_articles (section_id);

ALTER TABLE public.knowledge_sections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members can view knowledge_sections" ON public.knowledge_sections;
CREATE POLICY "Members can view knowledge_sections" ON public.knowledge_sections FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));
DROP POLICY IF EXISTS "Admins can manage knowledge_sections" ON public.knowledge_sections;
CREATE POLICY "Admins can manage knowledge_sections" ON public.knowledge_sections FOR ALL TO authenticated
  USING (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]))
  WITH CHECK (public.has_org_role((SELECT auth.uid()), organization_id, ARRAY['Owner'::text, 'Admin'::text]));
