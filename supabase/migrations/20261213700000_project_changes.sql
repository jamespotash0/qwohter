-- Project history: status, priority and due date changes, logged by trigger so board drags and every
-- other edit path record alike. project_activity gains these rows and a "Project created" one.

CREATE TABLE IF NOT EXISTS public.project_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL,
  field text NOT NULL CHECK (field IN ('workflow_status', 'priority', 'completion_date')),
  old_value text,
  new_value text,
  changed_by uuid,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_changes_project_idx ON public.project_changes (project_id, changed_at DESC);

ALTER TABLE public.project_changes ENABLE ROW LEVEL SECURITY;
-- Read only: rows are written by the trigger alone.
CREATE POLICY project_changes_select ON public.project_changes FOR SELECT TO authenticated
  USING (public.is_active_member((SELECT auth.uid()), organization_id));
GRANT SELECT ON public.project_changes TO authenticated;
GRANT ALL ON public.project_changes TO service_role;

CREATE OR REPLACE FUNCTION public.log_project_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.workflow_status IS DISTINCT FROM OLD.workflow_status THEN
    INSERT INTO project_changes (project_id, organization_id, field, old_value, new_value, changed_by)
    VALUES (NEW.id, NEW.organization_id, 'workflow_status', OLD.workflow_status, NEW.workflow_status, auth.uid());
  END IF;
  -- '' is the old "no priority"; treat it as NULL so a cleanup doesn't log a change.
  IF NULLIF(NEW.priority, '') IS DISTINCT FROM NULLIF(OLD.priority, '') THEN
    INSERT INTO project_changes (project_id, organization_id, field, old_value, new_value, changed_by)
    VALUES (NEW.id, NEW.organization_id, 'priority', NULLIF(OLD.priority, ''), NULLIF(NEW.priority, ''), auth.uid());
  END IF;
  IF NEW.completion_date IS DISTINCT FROM OLD.completion_date THEN
    INSERT INTO project_changes (project_id, organization_id, field, old_value, new_value, changed_by)
    VALUES (NEW.id, NEW.organization_id, 'completion_date', OLD.completion_date::text, NEW.completion_date::text, auth.uid());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS projects_log_changes ON public.projects;
CREATE TRIGGER projects_log_changes
  AFTER UPDATE OF workflow_status, priority, completion_date ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.log_project_changes();

CREATE OR REPLACE VIEW public.project_activity
WITH (security_invoker = true) AS
SELECT
  n.project_id, n.organization_id,
  n.created_at                                   AS occurred_at,
  'note'::text                                   AS kind,
  CASE WHEN n.is_pinned THEN 'Pinned note' ELSE 'Note' END AS title,
  n.body                                         AS detail,
  n.created_by                                   AS actor_id,
  'project_note'::text                           AS reference_type,
  n.id                                           AS reference_id,
  n.is_pinned                                    AS is_pinned
FROM public.project_notes n

UNION ALL

SELECT
  s.project_id, s.organization_id,
  s.created_at, 'shipment',
  'Shipment recorded' || COALESCE(' · ' || COALESCE(s.carrier_name, s.carrier_code), ''),
  COALESCE(s.tracking_number, s.pro_number, 'No tracking number'),
  s.created_by, 'shipment', s.id, false
FROM public.shipments s

UNION ALL

SELECT
  r.project_id, r.organization_id,
  r.created_at, 'delivery',
  'Delivery received' || COALESCE(' from ' || r.carrier, ''),
  (SELECT sum(rl.quantity)::text || ' received'
          || CASE WHEN sum(rl.quantity_damaged) > 0
                  THEN ', ' || sum(rl.quantity_damaged)::text || ' damaged'
                  ELSE '' END
   FROM public.receipt_lines rl WHERE rl.receipt_id = r.id),
  r.received_by, 'receipt', r.id, false
FROM public.receipts r

UNION ALL

SELECT
  co.project_id, co.organization_id,
  co.created_at, 'change_order',
  'Change order ' || co.status || COALESCE(' · ' || co.change_order_number, ''),
  co.title
    || CASE
         WHEN co.sell_delta_cents IS NOT NULL
           THEN ' · ' || to_char(co.sell_delta_cents / 100.0, 'FM999,999,990.00')
         WHEN co.sell_delta IS NOT NULL
           THEN ' · ' || to_char(co.sell_delta, 'FM999,999,990.00')
         ELSE ' · not yet priced'
       END,
  co.created_by, 'change_order', co.id, false
FROM public.change_orders co
WHERE co.project_id IS NOT NULL

UNION ALL

SELECT
  wo.project_id, wo.organization_id,
  COALESCE(wo.actual_end, wo.updated_at), 'site_visit',
  'Site visit ' || lower(wo.status),
  COALESCE(wo.site_visit_number, wo.work_type) || COALESCE(' · ' || wo.site_name, ''),
  NULL::uuid, 'site_visit', wo.id, false
FROM public.site_visits wo
WHERE wo.status IN ('Complete', 'Cancelled')

UNION ALL

SELECT
  pc.project_id, pc.organization_id,
  pc.changed_at, 'field_change',
  CASE pc.field
    WHEN 'workflow_status' THEN 'Status: ' || COALESCE(pc.new_value, 'none')
    WHEN 'priority' THEN 'Priority: ' || COALESCE(pc.new_value, 'none')
    ELSE 'Due date: ' || COALESCE(to_char(pc.new_value::date, 'Mon FMDD, YYYY'), 'none')
  END,
  CASE pc.field
    WHEN 'completion_date' THEN 'was ' || COALESCE(to_char(pc.old_value::date, 'Mon FMDD, YYYY'), 'none')
    ELSE 'was ' || COALESCE(pc.old_value, 'none')
  END,
  pc.changed_by, 'project_change', pc.id, false
FROM public.project_changes pc

UNION ALL

SELECT
  p.id, p.organization_id,
  p.created_at, 'project',
  'Project created', NULL::text,
  NULL::uuid, 'project', p.id, false
FROM public.projects p
WHERE p.created_at IS NOT NULL;

GRANT SELECT ON public.project_activity TO authenticated;
GRANT SELECT ON public.project_activity TO service_role;
