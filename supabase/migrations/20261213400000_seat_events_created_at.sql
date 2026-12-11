-- The default was now() AT TIME ZONE 'America/New_York': a local wall-clock time read back as UTC,
-- so every seat change was stamped 4-5 hours early. Earlier rows are left as they are.
ALTER TABLE public.subscription_seat_usage_events ALTER COLUMN created_at SET DEFAULT now();
