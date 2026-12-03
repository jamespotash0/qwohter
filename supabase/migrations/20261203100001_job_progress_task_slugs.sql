-- Open tasks counted by the board's done slug (legacy 'Done' kept for unconverted rows).
CREATE OR REPLACE VIEW public.project_progress
WITH (security_invoker = true) AS
WITH order_rollup AS (
  SELECT
    so.project_id,
    count(DISTINCT so.id)                    AS order_count,
    sum(p.qty_total)                         AS qty_total,
    sum(p.qty_purchasable)                   AS qty_purchasable,
    sum(p.qty_ordered)                       AS qty_ordered,
    sum(p.qty_received)                      AS qty_received,
    sum(p.qty_installed)                     AS qty_installed
  FROM public.sales_orders so
  JOIN public.sales_order_progress p ON p.sales_order_id = so.id
  WHERE so.status <> 'Cancelled'
  GROUP BY so.project_id
),
money AS (
  SELECT
    so.project_id,
    sum(ol.sell_price)                       AS sell_total,
    sum(ol.quantity * ol.unit_cost)          AS quoted_cost_total
  FROM public.sales_orders so
  JOIN public.order_lines ol ON ol.sales_order_id = so.id
  WHERE ol.status <> 'Cancelled'
  GROUP BY so.project_id
),
exposure AS (
  -- Acknowledged cost against the cost the quote was built on, across the job.
  SELECT so.project_id, sum(plv.quoted_cost_variance) AS cost_variance
  FROM public.sales_orders so
  JOIN public.po_line_variance plv ON plv.sales_order_id = so.id
  GROUP BY so.project_id
),
damage AS (
  SELECT so.project_id, sum(rl.quantity_damaged) AS qty_damaged
  FROM public.sales_orders so
  JOIN public.receipts r ON r.sales_order_id = so.id
  JOIN public.receipt_lines rl ON rl.receipt_id = r.id
  GROUP BY so.project_id
),
changes AS (
  SELECT
    project_id,
    count(*) FILTER (WHERE status IN ('Requested', 'Pricing', 'Submitted')) AS open_change_orders,
    sum(sell_delta) FILTER (WHERE status = 'Approved')                      AS approved_change_value
  FROM public.change_orders
  GROUP BY project_id
),
tasks AS (
  SELECT project_id, count(*) FILTER (WHERE status NOT IN ('done', 'Done')) AS open_tasks
  FROM public.project_tasks
  GROUP BY project_id
),
acks AS (
  SELECT so.project_id,
         count(*) FILTER (WHERE plv.variance_status = 'awaiting_ack') AS lines_awaiting_ack
  FROM public.sales_orders so
  JOIN public.po_line_variance plv ON plv.sales_order_id = so.id
  GROUP BY so.project_id
)
SELECT
  pr.id AS project_id,
  pr.organization_id,
  pr.workflow_status,

  COALESCE(o.order_count, 0)          AS order_count,
  COALESCE(o.qty_total, 0)            AS qty_total,
  COALESCE(o.qty_ordered, 0)          AS qty_ordered,
  COALESCE(o.qty_received, 0)         AS qty_received,
  COALESCE(o.qty_installed, 0)        AS qty_installed,

  COALESCE(m.sell_total, 0)           AS sell_total,
  COALESCE(m.quoted_cost_total, 0)    AS quoted_cost_total,
  e.cost_variance                     AS acknowledged_cost_variance,

  COALESCE(d.qty_damaged, 0)          AS qty_damaged,
  COALESCE(c.open_change_orders, 0)   AS open_change_orders,
  c.approved_change_value,
  COALESCE(t.open_tasks, 0)           AS open_tasks,
  COALESCE(a.lines_awaiting_ack, 0)   AS lines_awaiting_ack,

  CASE
    WHEN COALESCE(o.order_count, 0) = 0 THEN 'Quoted'
    WHEN COALESCE(o.qty_installed, 0) >= COALESCE(o.qty_total, 0)
     AND COALESCE(o.qty_total, 0) > 0                          THEN 'Ready to bill'
    WHEN COALESCE(o.qty_installed, 0) > 0                      THEN 'Installing'
    WHEN COALESCE(o.qty_received, 0) > 0                       THEN 'Receiving'
    WHEN COALESCE(o.qty_purchasable, 0) > 0
     AND COALESCE(o.qty_ordered, 0) >= COALESCE(o.qty_purchasable, 0)
                                                               THEN 'Awaiting delivery'
    WHEN COALESCE(o.qty_ordered, 0) > 0                        THEN 'Ordering'
    ELSE 'Released'
  END AS stage

FROM public.projects pr
LEFT JOIN order_rollup o ON o.project_id = pr.id
LEFT JOIN money       m ON m.project_id = pr.id
LEFT JOIN exposure    e ON e.project_id = pr.id
LEFT JOIN damage      d ON d.project_id = pr.id
LEFT JOIN changes     c ON c.project_id = pr.id
LEFT JOIN tasks       t ON t.project_id = pr.id
LEFT JOIN acks        a ON a.project_id = pr.id;
