# Deploying bid quoting to production

The migrations only add: new tables, columns, functions and policies. Everything
they replace (the product catalog, `project_attachments`, `vendors`) is removed
later by hand with `supabase/cleanup/remove_superseded_tables.sql`, once the new
frontend is live. So the migrations can go to production ahead of the code, and
the live `main` frontend keeps working. The one migration that drops tables removes the
retired AI assistant, which `main` doesn't mount or read.

Run everything from a checkout of the branch being shipped, in this order: backup, migrations, renderer on a preview,
functions, storage, frontend, smoke test, cleanup. The renderer ships with the frontend, and only the new frontend sends quotes, so
the functions can go first.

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

Pushes 1 and 2 are on production. Push 3 is too, but it was run by hand, so the migration history doesn't know. **Pushes 4 to 9** are what's left.

First check that all of push 3 is there. This must print `7`:

```bash
psql "$DB_URL" -Atc "select count(distinct proname) from (
  select proname from pg_proc where pronamespace = 'public'::regnamespace
    and proname in ('decide_ai_action', 'list_ai_activity', 'proposal_ai_history', 'record_quote_send', 'accept_quote_signature')
  union all select tgname from pg_trigger where tgname in ('proposal_signing_tokens_rules', 'proposal_signing_tokens_quote_guard')) x"
```

Then record it, before any `db push` (this changes only the history table), and push:

```bash
supabase migration repair --status applied 20261206300000 20261206400000
supabase migration list            # only 20261207100000, 20261207200000, 20261208100000, 20261208200000, 20261208300000 and 20261208400000 are missing on the remote
supabase db push --dry-run         # must list exactly 20261207100000_crew_cost_per_person.sql, 20261207200000_knowledge_articles.sql, 20261208100000_chat_variation.sql, 20261208200000_knowledge_sections.sql, 20261208300000_proposal_on_hold.sql and 20261208400000_won_jobs_and_change_orders.sql
supabase db push
```

If the check prints less than 7, skip the repair: both files are safe to run twice, so `db push` runs them along with pushes 4 to 9.

The quoting flow extends the existing `proposals` table (new columns
`contact_id`, `company_id`, `due_date`, `current_version_id`, `won_variation_id`;
new-flow rows have `flow = 'quote'`; `proposal_source` stays the legacy lead source). Its child tables are
`proposal_variations`, `proposal_files`, `proposal_lines`, `proposal_versions` and
`proposal_messages`; the proposal engine's rendered documents are `proposal_renders`.

### Push 1: proposal flow

1. `20261117000000_proposal_engine.sql`
2. `20261201000000_proposal_foundations.sql` (companies, contacts.company_id, attachments CHECKs widened, `allocate_document_number`, `projects_id_org_key`; the tables already exist on production, so this mostly adds the function and the new CHECK values)
3. `20261202000000_proposal_quoting.sql` (proposals columns, child tables, `change_orders`)
4. `20261202000001_proposal_quoting_tenant_guards.sql` (composite keys, customer refs + display copies, `find_or_create_customer`)
5. `20261203200000_proposal_kit_terms.sql`
6. `20261203200001_proposal_kit_sample_limits.sql`
7. `20261203300000_proposal_lock_and_apply_guard.sql`
8. `20261203300001_proposal_lock_side_doors.sql`

Push 1 drops `contacts_emails_not_empty` (contacts may be a name
only); that's the one removal, and it only loosens.

### Push 2: back office

9. `20261204100000_back_office.sql`
10. `20261206100000_drop_legacy_ai_assistant.sql` (drops the `ai_*` tables, their views and functions, and `proposals.ai_last_analyzed_at` / `ai_pending_suggestions_count`)
11. `20261206200000_proposal_numbers_per_org.sql` (proposal numbers unique per organization, not globally; fixes the `is_on_board` trigger)

Push 2 is on production (2026-12-06), so files 9 to 11 are frozen: changes need a new migration.

### Push 3: AI activity, send and sign

12. `20261206300000_ai_activity.sql` (`ai_prompts`, `ai_actions`, `proposal_messages.reply_to`, `decide_ai_action`, `list_ai_activity`, `proposal_ai_history`)
13. `20261206400000_send_quote_proposals.sql` (what each signing link and document was made from, `record_quote_send`, `accept_quote_signature`, and triggers that keep quote links pinned, finished once finished, and only cancellable by members; legacy links change as before)

Both were run on production by hand, so they are frozen too.

### Push 4: crew cost

14. `20261207100000_crew_cost_per_person.sql` (`crews.person_cost` and `cost_unit`). It must be in before the new frontend: **Settings › Crew** reads both.

### Push 5: Knowledge

15. `20261207200000_knowledge_articles.sql` (articles, files, their pages, `search_knowledge`, and the private `knowledge-files` bucket with its policies). Also before the new frontend: **Knowledge** reads them.

### Push 6: proposal editor

16. `20261208100000_chat_variation.sql` (the variation each chat message and wording request was about, `proposal_messages.then_wording`). Before the new `bid-chat` and `proposal-engine`, which write these, and the new frontend, which reads them.

### Push 7: Knowledge sections

17. `20261208200000_knowledge_sections.sql` (a company's own sections, and `knowledge_articles.section_id`). Before the new frontend: **Knowledge** reads both.

### Push 8: On-Hold

18. `20261208300000_proposal_on_hold.sql` (the `On-Hold` proposal status, and `record_quote_send` accepting it). Before the new `send-quote` and the new frontend.

### Push 9: won jobs and change orders

19. `20261208400000_won_jobs_and_change_orders.sql` (winning a quote proposal makes its project and sets its value to the won variation; `start_change_order`, `finish_change_order`; a won proposal can no longer leave Won). Before the new `bid-chat` and the new frontend.

### Push 10: billing and reminder jobs

20. `20261208500000_billing_and_reminder_jobs.sql` (`invoke_edge_function`, an hourly `sync-stripe-quantities` job at :15, and the signature reminder job pointed at this project instead of the old one). It reads two vault secrets, so add them first in the SQL editor:

```sql
select vault.create_secret('https://iukfjhzmjgvtxefhhshd.supabase.co/functions/v1', 'edge_functions_base_url');
select vault.create_secret('<service role key>', 'service_role_key');
```

Without them the jobs log a warning and do nothing.

### Push 11: drop products

21. `20261210200000_drop_products.sql`. Production already dropped `products` by hand on 2026-12-10; run it anyway (it does nothing there) so the migration is recorded.

### Push 12: hide Google tokens

22. `20261210300000_hide_google_tokens.sql`. The browser can no longer read `access_token` or `refresh_token`; edge functions still can. Ship with the frontend that names its columns, since the old one reads `select('*')` and would be refused.

### Push 13: caller checks, round two

23. `20261210400000_notification_job_via_vault.sql` (the notification job calls through `invoke_edge_function`, with the service key `check-due-notifications` now requires)
24. `20261210500000_attachment_path_in_org.sql`
25. `20261210600000_contact_us_rate_limit.sql`
26. `20261210700000_one_signature_per_link.sql` (skips the index with a warning if a link was ever signed twice)
27. `20261210800000_google_account_id.sql`

Deploy the scheduled-job functions in the same sitting as push 13, so the job and the function agree on the key.

### Push 14: hide QuickBooks

28. `20261210900000_hide_quickbooks.sql` turns off the QuickBooks cards in Settings → Integrations. The QuickBooks tables and rows stay.

### What push 2 does

It copies `project_attachments` rows into `attachments` and leaves the old table
in place, and links shipment, receipt and site-visit lines to `proposal_lines`.

Every file is safe to run twice, and pushes 1 and 2 were applied to a copy of the
production schema (push 1 alone, then push 2 on top) before release.

## 3. Try the PDF renderer on a preview

`/api/render-pdf` is a Vercel function in this branch, so `main` doesn't have it yet. Nobody has run it on Vercel before:
prove it on a preview first.

1. Make the secret, and keep this terminal open (step 4 uses it again):

   ```bash
   export PDF_RENDER_SECRET=$(openssl rand -hex 32); echo "$PDF_RENDER_SECRET"
   ```

2. In Vercel › Settings › Environment Variables add `PDF_RENDER_SECRET` with that value, for **Production and Preview**. A
   deployment only sees variables that were there when it was built.
3. Node: nothing to set. `engines` in `package.json` asks for 22.x, which Vercel uses over the project setting.
   `@sparticuz/chromium` needs it.
4. Push the branch to GitHub, or redeploy its preview if it has one. The build must pass with the 2 GB and 60 seconds `vercel.json` asks for.
5. Ask the preview for a PDF:

   ```bash
   SITE=https://<preview>.vercel.app
   BYPASS=<bypass secret>
   curl -sS -o check.pdf -w '%{http_code} %{content_type}\n' "$SITE/api/render-pdf" \
     -H "x-render-secret: $PDF_RENDER_SECRET" -H 'content-type: application/json' \
     -H "x-vercel-protection-bypass: $BYPASS" \
     -d '{"html":"<p>Hello</p>"}'
   ```

   Expect `200 application/pdf`, and `check.pdf` opens and says Hello. The first call is the slowest, because it unpacks Chrome.

Previews are normally behind Vercel's Deployment Protection. The bypass secret is made under Settings › Deployment Protection ›
Protection Bypass for Automation. If protection is off, leave that header out.

| Answer | Meaning |
|---|---|
| 401, a web page | Deployment Protection: wrong or missing bypass secret |
| 401 `{"error":"Unauthorized"}` | The renderer's own check: the secret differs, or was added after this deployment was built |
| 404, 405 or the app's own page | The function isn't in this deployment |
| 500, 503 or 504 | Chrome didn't start, died or took too long; the reason is in the function's log. Don't go on |

## 4. Deploy edge functions

`PDF_RENDER_URL` is the production address, with `www`. It starts to work when the frontend ships in step 6.

```bash
supabase secrets set PDF_RENDER_URL=https://www.qwohter.com/api/render-pdf PDF_RENDER_SECRET="$PDF_RENDER_SECRET"
supabase secrets list    # must also have ANTHROPIC_API_KEY, RESEND_API_KEY and APP_URL (https://www.qwohter.com)

supabase functions deploy proposal-engine
supabase functions deploy bid-chat
supabase functions deploy send-quote
supabase functions deploy download-quote
supabase functions deploy proposal-setup      # together with send-quote, not before
supabase functions deploy knowledge-read
supabase functions deploy knowledge-write
supabase functions deploy ask                 # searches Knowledge, so after push 5
supabase functions deploy submit-signature
supabase functions deploy get-signing-data
supabase functions deploy track-signing-view
supabase functions deploy signature-reminders
supabase functions deploy manage-seats
supabase functions deploy sync-stripe-quantities   # with push 10
# Caller checks (Dec 10): deploy all together
supabase functions deploy google-get-token
supabase functions deploy google-oauth-callback
supabase functions deploy google-disconnect
supabase functions deploy send-notification-email
supabase functions deploy send-invite
supabase functions deploy stripe-handler
supabase functions deploy stripe-webhook
# Caller checks, round two (with push 13)
for f in check-due-notifications process-notification-retry signature-reminders bid-ingest contact-us \
  get-signing-data track-signing-view submit-signature send-quote track-shipment tracking-webhook \
  google-risc-receiver create-portal-session create-trial-subscription get-invoices send-signup-invite manage-seats; do
  supabase functions deploy $f
done
supabase functions delete ip_tracking   # unused
```

`manage-seats` and `sync-stripe-quantities` need the live `STRIPE_SECRET_KEY`; they no longer fall back to the test key.

The new `proposal-setup` stops asking for a signature line in the closing text, because `send-quote` adds one to every document.

`ask`, `bid-chat`, `bid-ingest`, `proposal-setup` and `track-shipment` were last deployed from `eeec4acc`. Of those,
`proposal-setup`, `bid-chat` and `ask` need it again. Nothing `track-shipment` uses has changed, and `bid-ingest` uses only `costUsd` and types from the
changed `_shared/proposal-engine` files, and `costUsd` is the same. If the branch has moved on, look again:

```bash
git diff --stat eeec4acc -- supabase/functions
```

`supabase/config.toml` sets `verify_jwt = false` for these functions, because each one checks the user or the signing link itself.
Deploy from the repo so that setting goes with them.

## 5. Storage

Bid files and job paperwork live in `projects-attachments`, proposal PDFs in `proposal-documents`.

```bash
psql "$DB_URL" -c "select id, public from storage.buckets where id in ('projects-attachments', 'proposal-documents')"
psql "$DB_URL" -c "select policyname, cmd, roles, qual from pg_policies where schemaname = 'storage' and tablename = 'objects'
  and cmd in ('SELECT', 'ALL') and (qual like '%projects-attachments%' or qual like '%proposal-documents%')"
```

Expect both buckets with `public` = `f`, and for each a select policy for members of the company whose folder it is
(`projects_attachments_select`, `proposal_documents_select`). Without the second one, **Open Signed PDF** fails. If a bucket or policy is missing:

```bash
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/scripts/new-app-storage.sql
```

The script leaves an existing bucket as it is. If `proposal-documents` is public, make it private in the dashboard.

## 6. Ship the frontend

Merge to `main` and let Vercel deploy. Straight away, switch task statuses to
the new board slugs (the new frontend reads slugs, the old one read words):

```bash
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/cleanup/task_status_slugs.sql
```

Then ask production for a PDF, and expect `200 application/pdf` again:

```bash
curl -sS -o check.pdf -w '%{http_code} %{content_type}\n' https://www.qwohter.com/api/render-pdf \
  -H "x-render-secret: $PDF_RENDER_SECRET" -H 'content-type: application/json' -d '{"html":"<p>Hello</p>"}'
```

Until this works, sending fails with "The PDF couldn't be made"; everything else is unaffected.

## 7. Smoke test

Sign in, then check:

- the proposals list loads (legacy and new);
- a proposal opens its editor, with the document on the right;
- a project page loads its stage rail;
- **Settings › Crew** loads and saves a cost per person (push 4).

Upload one small quote to a test proposal and price it once in the chat. Then send and sign for real, with yourself as the customer:

1. Look the document over and use **Download PDF** once, then send the proposal to an address of yours that isn't the one you sign in with: nobody gets two emails
   about one signature.
2. Open the link from the email, in a private window. The PDF must show on the page (if the frame is blank, look in the browser's
   console for a blocked `frame-src`). Sign it.
3. The proposal turns Won. Under the status, **Open Signed PDF** shows the signature, the date and the right total.
4. Both emails arrive, to the customer and to the sender, with the signed PDF attached.

Do it once more with a long quote, 100 lines or more. Hosted functions get 2 seconds of CPU time per request, which the local ones
don't enforce, and reading and stamping a long PDF uses the most. If it runs out, the dealer sees "We couldn't confirm whether this
was sent" or the customer "We couldn't confirm that your signature was saved", and the log of `send-quote` or `submit-signature`
says the CPU limit was reached.

## 8. Remove the old tables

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
