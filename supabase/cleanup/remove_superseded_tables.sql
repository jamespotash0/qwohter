-- Removals held back from 20260819100000_dealer_back_office.sql so the migration push only adds.
-- Run by hand once the new frontend is live on main and the catalog is backed up (docs/guides/DEPLOY_BID_QUOTING.md).

-- Copy again first: the old frontend kept writing project_attachments until the switch.
DO $$
BEGIN
  IF to_regclass('public.project_attachments') IS NULL THEN
    RETURN;
  END IF;
    INSERT INTO public.attachments (
      id,
      organization_id,
      entity_type,
      entity_id,
      document_type,
      file_name,
      file_path,
      file_size,
      file_type,
      description,
      uploaded_by,
      created_at,
      updated_at
    )
    SELECT
      pa.id,
      pa.organization_id,
      'project',
      pa.project_id,
      CASE pa.category
        WHEN 'drawing'       THEN 'drawing'
        WHEN 'invoice'       THEN 'customer_invoice'
        WHEN 'photo'         THEN 'photo'
        WHEN 'contract'      THEN 'contract'
        WHEN 'proposal'      THEN 'proposal'
        WHEN 'specification' THEN 'specification'
        ELSE 'other'
      END,
      pa.file_name,
      pa.file_path,
      pa.file_size,
      pa.file_type,
      pa.description,
      -- project_attachments.uploaded_by is NOT NULL, but the user may since have
      -- been deleted; attachments.uploaded_by is ON DELETE SET NULL, so guard it.
      CASE WHEN EXISTS (SELECT 1 FROM auth.users u WHERE u.id = pa.uploaded_by)
           THEN pa.uploaded_by
           ELSE NULL
      END,
      pa.created_at,
      pa.updated_at
    FROM public.project_attachments pa
    -- Idempotent: re-running the migration must not duplicate rows.
    WHERE NOT EXISTS (
      SELECT 1 FROM public.attachments a WHERE a.id = pa.id
    );
END
$$;

DROP TABLE IF EXISTS public.project_attachments;

-- The trigger function existed only to stamp updated_at on that table;
-- attachments uses the shared handle_updated_at().
DROP FUNCTION IF EXISTS public.update_project_attachments_updated_at();

-- ============================================================================
-- Drop the product catalog hierarchy (the dealer keeps a flat products list)
-- ============================================================================
DROP VIEW IF EXISTS public.v_models_by_manufacturer;
DROP VIEW IF EXISTS public.v_manufacturers_by_domain;

DROP TABLE IF EXISTS public.config_option_group_metadata CASCADE;
DROP TABLE IF EXISTS public.config_value_sets CASCADE;
DROP TABLE IF EXISTS public.product_models CASCADE;
DROP TABLE IF EXISTS public.product_series CASCADE;
DROP TABLE IF EXISTS public.product_line CASCADE;
DROP TABLE IF EXISTS public.manufacturer_product_domains CASCADE;
DROP TABLE IF EXISTS public.product_manufacturers CASCADE;
DROP TABLE IF EXISTS public.product_category CASCADE;
DROP TABLE IF EXISTS public.product_domain CASCADE;

-- ============================================================================
-- Functions
-- ============================================================================
-- DROP TABLE ... CASCADE removes the triggers attached to these tables but not
-- the functions themselves, so anything specific to the catalog is dropped by
-- hand. Note that the updated_at triggers all called the SHARED
-- handle_updated_at(), which many surviving tables still use -- it stays.

-- Validated the configuration schema JSONB on product_models. The CHECK
-- constraint that called it went with the table.
DROP FUNCTION IF EXISTS public.is_valid_config_schema(jsonb);

-- Resolved a model's merged configuration (schema + option values + rules) for
-- the cascading product selector, which has been replaced by a flat picker over
-- `products`.
DROP FUNCTION IF EXISTS public.get_model_configuration(uuid);

-- Read option value sets for the configuration UI. Both were only ever called
-- through that UI, which is gone.
DROP FUNCTION IF EXISTS public.get_value_set(character varying);
DROP FUNCTION IF EXISTS public.get_value_sets_by_slugs(character varying[]);

-- Some local databases built a vendor address book from an earlier draft of
-- this file. No-op everywhere else.
DROP TABLE IF EXISTS public.vendor_discounts;
DROP TABLE IF EXISTS public.vendors;

-- Never called; removed rather than left implying cost was protected.
DROP FUNCTION IF EXISTS public.can_view_cost(uuid, uuid);
