-- Tasks can have several assignees. assigned_to stays as the first of them so
-- existing readers (emails, calendar, Ask) keep working.
ALTER TABLE public.project_tasks
  ADD COLUMN IF NOT EXISTS assignee_ids uuid[] NOT NULL DEFAULT '{}';

UPDATE public.project_tasks
  SET assignee_ids = ARRAY[assigned_to]
  WHERE assigned_to IS NOT NULL AND cardinality(assignee_ids) = 0;

CREATE INDEX IF NOT EXISTS idx_project_tasks_assignee_ids
  ON public.project_tasks USING gin (assignee_ids);

CREATE OR REPLACE FUNCTION public.sync_task_assignees()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Writers that only know assigned_to (older code) still work.
  IF TG_OP = 'INSERT' THEN
    IF cardinality(NEW.assignee_ids) = 0 AND NEW.assigned_to IS NOT NULL THEN
      NEW.assignee_ids := ARRAY[NEW.assigned_to];
    END IF;
    NEW.assigned_to := NEW.assignee_ids[1];
  ELSIF NEW.assignee_ids IS DISTINCT FROM OLD.assignee_ids THEN
    NEW.assigned_to := NEW.assignee_ids[1];
  ELSIF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
    NEW.assignee_ids := CASE WHEN NEW.assigned_to IS NULL THEN '{}' ELSE ARRAY[NEW.assigned_to] END;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_task_assignees ON public.project_tasks;
CREATE TRIGGER sync_task_assignees
  BEFORE INSERT OR UPDATE ON public.project_tasks
  FOR EACH ROW EXECUTE FUNCTION public.sync_task_assignees();

-- A task can have no priority; the board shows that instead of pretending it's Low.
ALTER TABLE public.project_tasks ALTER COLUMN priority DROP NOT NULL;
