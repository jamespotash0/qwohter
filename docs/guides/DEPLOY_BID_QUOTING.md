# Deploying bid quoting to production

The migrations only add: new tables, columns, functions and policies. Everything
they replace (the product catalog, `project_attachments`, `vendors`) is removed
later by hand with `supabase/cleanup/remove_superseded_tables.sql`, once the new
frontend is live. So the migrations can go to production ahead of the code, and
the live `main` frontend keeps working. The one migration that drops tables removes the
retired AI assistant, which `main` doesn't mount or read.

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

Two pushes. **Push 1** is the proposal flow, Knowledge › Proposal Style and change orders.
**Push 2** is the back office (crews, shipments, receipts, site visits, project
notes and progress) and goes later, on its own.

The quoting flow extends the existing `proposals` table (new columns
`contact_id`, `company_id`, `due_date`, `current_version_id`, `won_variation_id`;
new-flow rows have `flow = 'quote'`; `proposal_source` stays the legacy lead source). Its child tables are
`proposal_variations`, `proposal_files`, `proposal_lines`, `proposal_versions` and
`proposal_messages`; the proposal engine's rendered documents are `proposal_renders`.

```bash
supabase migration list            # compare local vs remote
supabase db push --dry-run         # must list exactly the files of the push you're doing
```

### Push 1: proposal flow

1. `20261117000000_proposal_engine.sql`
2. `20261201000000_proposal_foundations.sql` (companies, contacts.company_id, attachments CHECKs widened, `allocate_document_number`, `projects_id_org_key`; the tables already exist on production, so this mostly adds the function and the new CHECK values)
3. `20261202000000_proposal_quoting.sql` (proposals columns, child tables, `change_orders`)
4. `20261202000001_proposal_quoting_tenant_guards.sql` (composite keys, customer refs + display copies, `find_or_create_customer`)
5. `20261203200000_proposal_kit_terms.sql`
6. `20261203200001_proposal_kit_sample_limits.sql`
7. `20261203300000_proposal_lock_and_apply_guard.sql`
8. `20261203300001_proposal_lock_side_doors.sql`

To push only these while the push 2 files are in the repo, move them out of `supabase/migrations/` for the push (or
paste the eight files into the SQL editor in order). The live `main` frontend
keeps working on push 1. The **new** frontend needs push 2 too (the project pages
read `project_progress`, `project_activity` and `project_notes`), so the order is:

**push 1 → push 2 → new frontend → cleanup.**

Until push 2, the dashboard assistant's schedule tool answers "Scheduling isn't
set up yet." Push 1 drops `contacts_emails_not_empty` (contacts may be a name
only); that's the one removal, and it only loosens.

### Push 2: back office

9. `20261204100000_back_office.sql`
10. `20261206100000_drop_legacy_ai_assistant.sql` (drops the `ai_*` tables, their views and functions, and `proposals.ai_last_analyzed_at` / `ai_pending_suggestions_count`)
11. `20261206200000_proposal_numbers_per_org.sql` (proposal numbers unique per organization, not globally; fixes the `is_on_board` trigger)

Push 2 is on production (2026-12-06), so files 9 to 11 are frozen: changes need a new migration.

### Push 3: AI activity, send and sign

12. `20261206300000_ai_activity.sql` (`ai_prompts`, `ai_actions`, `proposal_messages.reply_to`, `decide_ai_action`, `list_ai_activity`, `proposal_ai_history`)
13. `20261206400000_send_quote_proposals.sql` (what each signing link and document was made from, `record_quote_send`, `accept_quote_signature`, and triggers that keep quote links pinned, finished once finished, and only cancellable by members; legacy links change as before)

### Push 4: proposal editor

14. `20261208100000_chat_variation.sql` (the variation each chat message and wording request was about, `proposal_messages.then_wording`)

Then deploy `bid-chat`, `proposal-engine`, `send-quote` and `download-quote`, then the frontend. `bid-chat` and the new page both
fail without this file.

### What push 2 does

It copies `project_attachments` rows into `attachments` and leaves the old table
in place, and links shipment, receipt and site-visit lines to `proposal_lines`.

Every file is safe to run twice, and both pushes were applied to a copy of the
production schema (push 1 alone, then push 2 on top) before release.

## 3. Deploy edge functions

```bash
supabase secrets list | grep ANTHROPIC_API_KEY   # must be set
supabase functions deploy bid-ingest
supabase functions deploy bid-chat
supabase functions deploy ask
supabase functions deploy proposal-setup
supabase functions deploy proposal-engine
supabase functions deploy track-shipment   # now reads shipments.project_id
# Sending and signing, after push 3 and with PDF_RENDER_URL and PDF_RENDER_SECRET set (also in Vercel, then redeploy there).
supabase functions deploy send-quote
supabase functions deploy download-quote
supabase functions deploy send-for-signature
supabase functions deploy submit-signature
supabase functions deploy get-signing-data
supabase functions deploy track-signing-view
supabase functions deploy signature-reminders
```

Push `20261206300000_ai_activity.sql` **before** deploying `ask`, `bid-chat` and
`proposal-setup`: `bid-chat` writes `proposal_messages.reply_to`, which that file adds.

`supabase/config.toml` sets `verify_jwt = false` for the bid, ask and proposal
functions, because each one checks the user itself. Deploy from the repo so
that setting goes with them.

## 4. Storage

Run `supabase/scripts/new-app-storage.sql` **only if** the
`projects-attachments` bucket or its policies are missing (bid files and job
paperwork live there). Sending needs `proposal-documents`, which must be private:

```bash
psql "$DB_URL" -c "select id, public from storage.buckets where id in ('projects-attachments', 'proposal-documents')"
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/scripts/new-app-storage.sql   # only if missing
```

## 5. Smoke test

Sign in, then check:

- the proposals list loads (legacy and new);
- a proposal opens its workspace;
- a project page loads its stage rail;
- **Settings › Crew** loads (after push 2).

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
