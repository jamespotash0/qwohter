# Deploying bid quoting to production

The bid-quoting branch changes the schema under code that is live on `main`.
Do these steps in order and in one sitting. The migrations drop tables that the
current `main` frontend still reads, so the database and the frontend must
change together.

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

## 2. Export what the back-office migration drops

`20260819100000_dealer_back_office.sql` drops the old product catalog,
`project_attachments` (after copying its rows into `attachments`), and the
`vendors` / `vendor_discounts` address book. James decided to drop the catalog
after a backup, so export those tables on their own as well.

CLI v2.72 has no per-table flag on `supabase db dump` (only `-x` to exclude), so
use `pg_dump` directly. Its major version must match the server's.

```bash
pg_dump "$DB_URL" --data-only --column-inserts \
  -t public.product_models -t public.product_series -t public.product_line \
  -t public.product_manufacturers -t public.product_category -t public.product_domain \
  -t public.manufacturer_product_domains -t public.config_value_sets \
  -t public.config_option_group_metadata \
  -f catalog-export.sql

pg_dump "$DB_URL" --data-only --column-inserts \
  -t public.project_attachments -t public.vendors -t public.vendor_discounts \
  -f attachments-vendors-export.sql
```

A table that does not exist on production makes `pg_dump` fail with "no
matching tables". Drop that `-t` and re-run.

## 3. Ship code and schema together

The live `main` frontend reads `project_attachments` and the catalog tables.
Running the migrations before the new frontend is live breaks project files
and the product picker for everyone in the meantime. Order:

1. Merge the branch to `main`, but hold the Vercel production deploy (or
   deploy and promote right after step 4).
2. Run steps 4–6.
3. Promote the frontend deploy.

Keep the window short: in-app traffic during it hits a schema the old code
doesn't know.

## 4. Push the migrations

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

The seven migrations, in order:

1. `20260819100000_dealer_back_office.sql`
2. `20261117000000_proposal_engine.sql`
3. `20261202000000_bids.sql`
4. `20261202000001_bids_tenant_guards.sql`
5. `20261203100000_task_status_slugs.sql`
6. `20261203200000_proposal_kit_terms.sql`
7. `20261203200001_proposal_kit_sample_limits.sql`

The back-office migration is safe on a database built from
`supabase/scripts/new-app-*.sql`, where `companies`, `attachments`, `vendors`
and `vendor_discounts` already exist and `project_attachments` does not. It
deletes attachment rows on ordering-era entity types and re-labels
`acknowledgment` documents as `other`.

## 5. Deploy edge functions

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

## 6. Storage

Run `supabase/scripts/new-app-storage.sql` **only if** the
`projects-attachments` bucket or its policies are missing (bid files and job
paperwork live there):

```bash
psql "$DB_URL" -c "select id from storage.buckets where id = 'projects-attachments'"
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/scripts/new-app-storage.sql   # only if missing
```

## 7. Smoke test

Sign in, then check:

- the proposals list loads (legacy and new);
- a proposal opens its workspace;
- a project page loads its stage rail;
- **Settings › Crews** loads.

Upload one small quote to a test proposal and price it once in the chat.
