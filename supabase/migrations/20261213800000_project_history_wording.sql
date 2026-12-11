-- History wording: each event is a lowercase phrase read after the person's name, e.g. "Jane Doe changed priority
-- from High to Low". The UI capitalizes it when no one is named (site visits, project created).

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
  'added a shipment' || COALESCE(' via ' || COALESCE(s.carrier_name, s.carrier_code), ''),
  COALESCE(s.tracking_number, s.pro_number, 'No tracking number'),
  s.created_by, 'shipment', s.id, false
FROM public.shipments s

UNION ALL

SELECT
  r.project_id, r.organization_id,
  r.created_at, 'delivery',
  'received a delivery' || COALESCE(' from ' || r.carrier, ''),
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
  'logged change order' || COALESCE(' ' || co.change_order_number, '') || ' · ' || lower(co.status),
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
  'site visit ' || CASE wo.status WHEN 'Complete' THEN 'completed' ELSE 'cancelled' END,
  COALESCE(wo.site_visit_number, wo.work_type) || COALESCE(' · ' || wo.site_name, ''),
  NULL::uuid, 'site_visit', wo.id, false
FROM public.site_visits wo
WHERE wo.status IN ('Complete', 'Cancelled')

UNION ALL

SELECT
  pc.project_id, pc.organization_id,
  pc.changed_at, 'field_change',
  -- Read after the person's name: "Jane Doe changed priority from High to Low".
  CASE
    WHEN pc.old_value IS NULL THEN 'set ' || f.label || ' to ' || f.new_v
    WHEN pc.new_value IS NULL THEN 'removed the ' || f.label
    ELSE 'changed ' || f.label || ' from ' || f.old_v || ' to ' || f.new_v
  END,
  NULL::text,
  pc.changed_by, 'project_change', pc.id, false
FROM public.project_changes pc
CROSS JOIN LATERAL (
  SELECT
    CASE pc.field WHEN 'workflow_status' THEN 'status' WHEN 'priority' THEN 'priority' ELSE 'due date' END AS label,
    CASE WHEN pc.field = 'completion_date' THEN to_char(pc.old_value::date, 'Mon FMDD, YYYY') ELSE pc.old_value END AS old_v,
    CASE WHEN pc.field = 'completion_date' THEN to_char(pc.new_value::date, 'Mon FMDD, YYYY') ELSE pc.new_value END AS new_v
) f

UNION ALL

SELECT
  p.id, p.organization_id,
  p.created_at, 'project',
  'project created', NULL::text,
  NULL::uuid, 'project', p.id, false
FROM public.projects p
WHERE p.created_at IS NOT NULL;

GRANT SELECT ON public.project_activity TO authenticated;
GRANT SELECT ON public.project_activity TO service_role;
