-- Crew cost is per person, by the day or the hour. hourly_cost never said person or whole crew, so it isn't
-- converted: it stays until someone enters the cost per person.
ALTER TABLE public.crews
  ADD COLUMN IF NOT EXISTS person_cost numeric CHECK (person_cost >= 0),
  ADD COLUMN IF NOT EXISTS cost_unit text NOT NULL DEFAULT 'day' CHECK (cost_unit IN ('day', 'hour'));

COMMENT ON COLUMN public.crews.person_cost IS 'Burdened cost of one person for one cost_unit';
COMMENT ON COLUMN public.crews.hourly_cost IS 'Replaced by person_cost. Ambiguous (person or crew); do not price from it';
