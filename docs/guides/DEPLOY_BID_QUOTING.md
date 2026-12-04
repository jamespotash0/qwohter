# Deploying bid quoting to production

The migrations only add: new tables, columns, functions and policies. Everything
they replace (the product catalog, `project_attachments`, `vendors`) is removed
later by hand with `supabase/cleanup/remove_superseded_tables.sql`, once the new
frontend is live. So the migrations can go to production ahead of the code, and
the live `main` frontend keeps working.

Below, `$DB_URL` is the production session-mode connection string (port 5432,
see [NEW_PROJECT_SETUP.md](NEW_PROJECT_SETUP.md)). The project is linked
(`supabase link`) or passed with `--db-url`.

## 1. Full backup

```bash
supabase db dump -f backup-pre-bids.sql                 # schema
supabase db dump --data-only -f backup-pre-bids-data.sql  # data
```

Keep both files outside the repo. They are the way back if anything below goes
wrong.

## 2. Push the migrations

```bash
supabase migration list            # compare local vs remote
```

Production already has `20260909000000_grace_period_requires_payment_method`.
`20260819100000` sorts *before* it, so a plain `db push` refuses (it only
appends after the last applied version). If `migration list` shows 20260909
without a remote entry, mark it applied first:

```bash
supabase migration repair --status applied 20260909000000
```

Then:

```bash
supabase db push --include-all --dry-run   # must list exactly the seven below
supabase db push --include-all
```

The eight migrations, in order:

1. `20260819100000_dealer_back_office.sql`
2. `20261117000000_proposal_engine.sql`
3. `20261202000000_bids.sql`
4. `20261202000001_bids_tenant_guards.sql`
5. `20261203200000_proposal_kit_terms.sql`
6. `20261203200001_proposal_kit_sample_limits.sql`
7. `20261203300000_bid_lock_and_apply_guard.sql`
8. `20261203300001_bid_lock_side_doors.sql`

The back-office migration copies `project_attachments` rows into `attachments`
and leaves the old table in place. It deletes attachment rows on ordering-era
entity types (none exist on production) and re-labels `acknowledgment` documents
as `other`.

Without the CLI, paste each file into the SQL editor in that order. Every file
is safe to run twice.

## 3. Deploy edge functions

```bash
supabase secrets list | grep ANTHROPIC_API_KEY   # must be set
supabase functions deploy bid-ingest
supabase functions deploy bid-chat
supabase functions deploy ask
supabase functions deploy proposal-setup
supabase functions deploy proposal-engine
supabase functions deploy ai-workflow-agent
supabase functions deploy track-shipment   # now reads shipments.project_id
```

`supabase/config.toml` sets `verify_jwt = false` for the bid, ask and proposal
functions, because each one checks the user itself. Deploy from the repo so
that setting goes with them.

## 4. Storage

Run `supabase/scripts/new-app-storage.sql` **only if** the
`projects-attachments` bucket or its policies are missing (bid files and job
paperwork live there):

```bash
psql "$DB_URL" -c "select id from storage.buckets where id = 'projects-attachments'"
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/scripts/new-app-storage.sql   # only if missing
```

## 5. Smoke test

Sign in, then check:

- the proposals list loads (legacy and new);
- a proposal opens its workspace;
- a project page loads its stage rail;
- **Settings › Crews** loads.

Upload one small quote to a test proposal and price it once in the chat.

## 6. Ship the frontend, then remove the old tables

Merge to `main` and let Vercel deploy. Straight away, switch task statuses to
the new board slugs (the new frontend reads slugs, the old one read words):

```bash
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/cleanup/task_status_slugs.sql
```

Once the smoke test passes, export what the cleanup drops, then run it:

```bash
pg_dump "$DB_URL" --data-only --column-inserts \
  -t public.product_models -t public.product_series -t public.product_line \
  -t public.product_manufacturers -t public.product_category -t public.product_domain \
  -t public.manufacturer_product_domains -t public.config_value_sets \
  -t public.config_option_group_metadata -t public.project_attachments \
  -f superseded-export.sql
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/cleanup/remove_superseded_tables.sql
```

`pg_dump` fails with "no matching tables" for a table production lacks; drop
that `-t` and re-run. The cleanup copies `project_attachments` again before
dropping it, so files uploaded through the old frontend in the meantime are kept.
