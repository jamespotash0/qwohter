-- Failed emails were queued in notification_retry_queue but process-notification-retry was never scheduled.
-- invoke_edge_function sends the service role key the function requires.
SELECT cron.unschedule('process-notification-retry')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-notification-retry');

SELECT cron.schedule(
  'process-notification-retry',
  '*/10 * * * *',
  $$SELECT public.invoke_edge_function('process-notification-retry')$$
);
