-- Live shipment alerts: every tracking status change notifies the project's task assignees plus owners and admins.
-- A trigger, not edge-function code, so the carrier webhook, the hourly poller and a hand-marked delivery all alert alike.

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type = ANY (ARRAY[
  'task_assigned', 'task_due', 'task_reminder', 'reminder', 'update_mention', 'update_reply', 'general',
  'signature_sent', 'signature_viewed', 'signature_signed', 'proposal_submitted', 'proposal_won', 'proposal_rejected',
  'approval_requested', 'approval_approved', 'approval_rejected', 'reminder_due', 'member_joined',
  'payment_success', 'payment_failed', 'trial_ending', 'subscription_activated', 'subscription_canceled',
  'subscription_renewed', 'seat_count_changed', 'shipment_update'
]::text[]));

CREATE OR REPLACE FUNCTION public.notify_shipment_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_label text;
  v_project text;
  v_shipment text;
BEGIN
  -- Same wording as the app's tracking badges (src/lib/tracking/status.ts).
  v_label := CASE NEW.tracking_status
    WHEN 'pending' THEN 'Awaiting first scan'
    WHEN 'info_received' THEN 'Booked, not picked up'
    WHEN 'in_transit' THEN 'In transit'
    WHEN 'out_for_delivery' THEN 'Out for delivery'
    WHEN 'available_for_pickup' THEN 'Ready for pickup'
    WHEN 'attempt_failed' THEN 'Delivery attempted'
    WHEN 'delivered' THEN 'Delivered'
    WHEN 'exception' THEN 'Exception'
    WHEN 'expired' THEN 'No longer tracked'
    ELSE 'Unknown'
  END;

  SELECT COALESCE(pr.project_name, pr.proposal_number, 'a project') INTO v_project
  FROM projects p LEFT JOIN proposals pr ON pr.id = p.proposal_id
  WHERE p.id = NEW.project_id;

  v_shipment := concat_ws(' ', COALESCE(NEW.carrier_name, NEW.carrier_code, 'Shipment'),
                          COALESCE(NEW.pro_number, NEW.tracking_number));

  INSERT INTO notifications (user_id, organization_id, type, title, message, link, metadata)
  SELECT r.user_id, NEW.organization_id, 'shipment_update',
         v_label || ': ' || COALESCE(v_project, 'a project'),
         v_shipment || COALESCE(' · ' || NULLIF(trim(NEW.tracking_status_detail), ''), ''),
         '/project-board?project=' || NEW.project_id || '&tab=shipments',
         jsonb_build_object('project_id', NEW.project_id, 'shipment_id', NEW.id,
                            'from_status', OLD.tracking_status, 'to_status', NEW.tracking_status)
  FROM (
    SELECT m.user_id FROM memberships m
    WHERE m.organization_id = NEW.organization_id AND m.status = 'Active' AND m.role IN ('Owner', 'Admin')
    UNION
    SELECT m.user_id FROM project_tasks t
    CROSS JOIN LATERAL unnest(t.assignee_ids) AS a(user_id)
    JOIN memberships m ON m.user_id = a.user_id AND m.organization_id = NEW.organization_id AND m.status = 'Active'
    WHERE t.project_id = NEW.project_id
  ) r
  -- Whoever marked it delivered by hand already knows.
  WHERE r.user_id IS DISTINCT FROM auth.uid();

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_shipment_status_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS shipment_status_notify ON public.shipments;
CREATE TRIGGER shipment_status_notify
  AFTER UPDATE OF tracking_status ON public.shipments
  FOR EACH ROW
  WHEN (OLD.tracking_status IS DISTINCT FROM NEW.tracking_status)
  EXECUTE FUNCTION public.notify_shipment_status_change();

COMMENT ON FUNCTION public.notify_shipment_status_change() IS
  'Notifies task assignees on the project plus owners/admins when a shipment''s tracking status changes.';
