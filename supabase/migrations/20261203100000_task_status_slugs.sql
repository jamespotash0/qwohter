-- Task status uses the board's column slugs; convert legacy words where the org has that column.
UPDATE project_tasks t
SET status = m.slug
FROM (VALUES ('To Do', 'todo'), ('In Progress', 'in_progress'), ('Done', 'done')) AS m(old, slug)
WHERE t.status = m.old
  AND EXISTS (
    SELECT 1 FROM task_board_columns c
    WHERE c.organization_id = t.organization_id AND c.slug = m.slug
  );

ALTER TABLE project_tasks ALTER COLUMN status SET DEFAULT 'todo';
