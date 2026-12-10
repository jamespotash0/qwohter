-- Index every public foreign key that no index already leads with, so parent deletes and joins don't scan.
DO $$
DECLARE
  fk record;
  idx text;
  added int := 0;
BEGIN
  FOR fk IN
    SELECT c.conrelid::regclass AS tbl, cl.relname AS tname, c.conkey,
           (SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord)
              FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS cols,
           (SELECT string_agg(a.attname, '_' ORDER BY k.ord)
              FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord)
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS colnames
    FROM pg_constraint c
    JOIN pg_class cl ON cl.oid = c.conrelid
    WHERE c.contype = 'f' AND cl.relnamespace = 'public'::regnamespace
      AND NOT EXISTS (
        SELECT 1 FROM pg_index i
        WHERE i.indrelid = c.conrelid
          -- Same columns in the same order; the linter doesn't count (b, a) as covering (a, b).
          AND (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] = c.conkey
      )
  LOOP
    idx := left('idx_' || fk.tname || '_' || fk.colnames, 63);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %s (%s)', idx, fk.tbl, fk.cols);
    added := added + 1;
  END LOOP;
  RAISE NOTICE 'Added % foreign key indexes', added;
END $$;
