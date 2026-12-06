-- Proposal numbers are per organization: every org counts from its own P1001, so a global unique
-- rule made a second org's first proposal fail.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'proposals_org_number_key' AND conrelid = 'public.proposals'::regclass
  ) THEN
    ALTER TABLE public.proposals
      ADD CONSTRAINT proposals_org_number_key UNIQUE (organization_id, proposal_number);
  END IF;
END $$;
ALTER TABLE public.proposals DROP CONSTRAINT IF EXISTS proposals_proposal_number_key;

-- Same function; its INSERT listed proposal_id twice, so setting is_on_board directly always failed.
CREATE OR REPLACE FUNCTION public.sync_projects_from_proposal_is_on_board() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  next_order integer;
BEGIN
  IF NEW.is_on_board = true AND (OLD.is_on_board = false OR OLD.is_on_board IS NULL) THEN
    IF NOT check_proposal_is_main_version_and_won(NEW.id) THEN
      RAISE EXCEPTION 'Cannot add to board: proposal must be main version with Won status';
    END IF;

    -- The app creates the project first, then sets the flag.
    IF NOT EXISTS (SELECT 1 FROM projects WHERE proposal_id = NEW.id) THEN
      SELECT COALESCE(MAX(board_order), 0) + 1 INTO next_order
      FROM projects
      WHERE organization_id = NEW.organization_id AND workflow_status = 'To Do';

      INSERT INTO projects (proposal_id, organization_id, workflow_status, board_order)
      VALUES (NEW.id, NEW.organization_id, 'To Do', next_order);
    END IF;

  ELSIF NEW.is_on_board = false AND OLD.is_on_board = true THEN
    DELETE FROM projects WHERE proposal_id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;
