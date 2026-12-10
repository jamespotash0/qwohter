-- An attachment row may only point at a file in its own organization's folder. Edge functions read
-- and delete these paths with the service role, so a row aimed at another org's file was a way in.
CREATE OR REPLACE FUNCTION public.attachment_path_in_org() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.file_path IS NOT NULL AND (NEW.file_path NOT LIKE NEW.organization_id::text || '/%' OR NEW.file_path LIKE '%..%') THEN
    RAISE EXCEPTION 'Attachment file must be in its organization''s folder' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS attachment_path_in_org ON public.attachments;
CREATE TRIGGER attachment_path_in_org BEFORE INSERT OR UPDATE OF file_path, organization_id ON public.attachments
  FOR EACH ROW EXECUTE FUNCTION public.attachment_path_in_org();
