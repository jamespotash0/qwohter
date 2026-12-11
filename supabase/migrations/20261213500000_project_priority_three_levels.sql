-- Projects and tasks share one priority picker, so projects move to the tasks' three levels.
UPDATE public.projects SET priority = 'High' WHERE priority = 'Highest';
UPDATE public.projects SET priority = 'Low' WHERE priority = 'Lowest';
UPDATE public.projects SET priority = NULL WHERE priority NOT IN ('Low', 'Medium', 'High');
ALTER TABLE public.projects ALTER COLUMN priority SET DEFAULT NULL;
ALTER TABLE public.projects ADD CONSTRAINT projects_priority_check
  CHECK (priority IS NULL OR priority IN ('Low', 'Medium', 'High'));
COMMENT ON COLUMN public.projects.priority IS 'Low, Medium or High; NULL for none. Same scale as project_tasks.priority.';
