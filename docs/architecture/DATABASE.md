# Database Architecture

## Overview

- **Database:** PostgreSQL via Supabase
- **Multi-tenancy:** Organization-based isolation via RLS
- **Flexible Data:** JSONB for form data and configurations
- **Primary keys:** `uuid` defaulting to `gen_random_uuid()` (core PostgreSQL, no extension needed)

### Extensions

| Extension | Purpose |
|-----------|---------|
| `plpgsql` | Core procedural language |
| `pgcrypto` | Required by Supabase Auth for password hashing |
| `pg_cron` | Scheduled jobs (profile cleanup, signing reminders) |
| `pg_net` | Async HTTP, backs Database Webhooks |
| `pg_graphql` | Supabase-managed GraphQL endpoint (unused by the app) |
| `pg_stat_statements` | Query performance statistics |
| `supabase_vault` | Secret storage |

Do **not** reintroduce `uuid-ossp`. It was retired in
`20260819000000_consolidate_uuid_generation.sql` — `gen_random_uuid()` has been
in core PostgreSQL since 13 and is what every table uses.

## Core Tables

### Organizations & Users

```
organizations
├── id (uuid, PK)
├── name
├── prefix (for proposal numbering, e.g., "SR")
├── organization_info (JSONB - address, phone, logo_url)
├── settings (JSONB - workflow settings)
└── created_at, updated_at

profiles
├── id (uuid, PK, references auth.users)
├── email
├── full_name
├── avatar_url
├── is_super_admin (boolean)
└── created_at, updated_at

memberships
├── id (uuid, PK)
├── user_id (FK → profiles)
├── organization_id (FK → organizations)
├── role ('Owner' | 'Admin' | 'Member')
├── status ('Active' | 'Pending' | 'Inactive')
├── join_type ('Created' | 'Invited' | 'Joined')
└── created_at, updated_at
```

### Proposals & Projects

```
proposals
├── id (uuid, PK)
├── organization_id (FK)
├── proposal_number (e.g., "SR-1005.2"; unique per organization)
├── form_id (uuid; legacy, no FK since `forms` was dropped 2026-12-13)
├── form_data (JSONB - legacy form fields; still read by analytics and the proposal engine)
├── status ('Draft' | 'Submitted' | 'On-Hold' | 'Won' | 'Rejected' | 'Pending Approval')
├── project_name, client_name, client_company, job_location
├── total_value (numeric)
├── parent_proposal_id, is_main_version (legacy versioning; quotes version in proposal_versions)
├── submitted_at, won_at, rejected_at
└── created_at, updated_at

projects
├── id (uuid, PK)
├── organization_id (FK)
├── proposal_id (FK → proposals)
├── workflow_status (text - kanban column)
├── board_order (integer - order in column)
├── priority (text - Low | Medium | High, or NULL; CHECK projects_priority_check)
└── created_at, updated_at

project_tasks
├── id (uuid, PK)
├── project_id (FK → projects)
├── status (text - task_board_columns.slug: todo, in_progress, done...; migration 20261203100000 converted legacy 'To Do'/'In Progress'/'Done' and set default 'todo')
├── reference (e.g., "CW-1")
├── title, description
├── priority ('Low' | 'Medium' | 'High' | 'Urgent')
├── due_date
├── assignee_ids (uuid[], any number of assignees; GIN index)
├── assigned_to (FK → profiles; first of assignee_ids, kept in sync by trigger sync_task_assignees)
└── created_at, updated_at
```

### Proposal Engine

AI-written proposal documents ([PROPOSAL_ENGINE_PLAN.md](../plans/PROPOSAL_ENGINE_PLAN.md)). For legacy proposals, gated by
`organizations.proposal_engine_enabled` (boolean, default false); quote proposals always use it.

```
knowledge_sections       (the company's own sections; names unique per company)
knowledge_articles       (Knowledge help center: type sop | spec | general; manufacturer only on spec; section_id only on general)
├── icon (an emoji), body (Tiptap JSON), body_text (its plain text, for search), preview (its start, for cards)
└── knowledge_files      (private bucket knowledge-files; status reading | ready | unsupported | failed; thumb_path, a picture of page 1)
    └── knowledge_pages  (text per page or sheet, with a full-text index)
    (members read, Owners and Admins write; search_knowledge(org, query) runs under the caller's RLS)

proposal_kits            (one per org)
├── organization_id (FK, unique)
├── rules_md (text - house rules the engine follows)
├── locked_blocks (JSONB - {name: html}; legal text placed as {{block:name}}, never written by the model)
├── terms (JSONB - {depositPct?, validityDays?, paymentTerms?}; defaults kept by Knowledge → Proposal Style)
└── updated_by, updated_at

proposal_kit_samples     (past proposals the engine imitates)
├── organization_id (FK)
├── storage_path ("{org_id}/{filename}" in the private proposal-kit-samples bucket; PDF only, 10 MB max)
├── (insert trigger proposal_kit_samples_limit: at most 5 per org)
└── filename, mime, created_at

proposal_renders         (append-only rendered documents, `source` draft/patch/refill/edit; `edit` = the dealer's own typed text or undo, no model; not proposal_documents (attachments) or proposal_versions (priced snapshots))
├── organization_id, proposal_id (FK)
├── version (unique per proposal, shared by its variations; a racing second insert fails and the caller retries)
├── template_html (HTML with {{slots}}), view_snapshot (JSONB - values it was rendered with; the logo is a short
│   reference, and quote documents add `locked`, their closing text as written)
├── locked_overrides (JSONB {name: {html, reason, asked?}} - this proposal's own edits to locked blocks; asked = its figures came from the dealer's request)
├── terms_overrides (JSONB {depositPct?, validityDays?, paymentTerms?} - this quote's own terms, set on request; the kit's terms fill the rest)
├── variation_id, proposal_version_id (quote proposals: what it was written from; null on legacy renders)
├── source ('draft' | 'patch' | 'refill'), instruction
├── model, input_tokens, output_tokens, cost_usd (of the call that produced this version)
└── created_by, created_at

proposal_ai_usage        (one row per model call, including failed and refused ones)
├── organization_id, proposal_id
└── model, input_tokens, output_tokens, cost_usd (all >= 0), created_at

proposal_ai_spend_monthly (view over proposal_ai_usage, security_invoker) → organization_id, month, cost_usd
admin_ai_costs(p_from, p_to) (SECURITY DEFINER, super admins only) → cost by company, person, feature (`call`) and model
proposal_ai_usage.user_id   who made the call; feeds the per-person hourly AI limit
```

RLS: members read all four. Owner/Admin manage kits and samples and delete renders. Nobody but the
`proposal-engine` function (service role) inserts renders or usage: a member-written render could carry
unvalidated HTML, and a member-written usage row could hide spend.

### Signing & Activity

```
proposal_signing_tokens
├── id (uuid, PK)
├── proposal_id (FK → proposals)
├── token (text, unique - signing URL token)
├── client_email (text)
├── expires_at (timestamptz - typically 30 days)
├── signed_at (timestamptz)
├── signature_data (JSONB - signature image, metadata)
├── signature_positions (JSONB - detected marker coordinates from PDF scan)
├── unsigned_pdf_hash (text - SHA-256 hash for tamper detection)
├── reminder_config (JSONB - {enabled, interval_days, max_reminders})
├── last_reminder_sent_at (timestamptz)
├── reminder_count (integer, default 0)
├── proposal_version_id, variation_id, render_id, total_cents (quote proposals: exactly what was sent; all set or all null, null on legacy links)
└── created_at (timestamptz)

proposal_signing_activity
├── id (uuid, PK)
├── signing_token_id (FK → proposal_signing_tokens)
├── event (text - 'Sent' | 'Viewed' | 'Signed' | 'Reminder' | 'TamperDetected' | etc.)
├── metadata (JSONB - event-specific data)
└── created_at (timestamptz)
```

### Auth Rate Limits

```
auth_rate_limits
├── id (uuid, PK)
├── action (text - rate limit action type)
├── identifier (text - IP or token identifier)
├── attempts (integer)
├── last_attempt_at (timestamptz)
└── created_at (timestamptz)

-- CHECK constraint on action includes:
-- 'signing-get', 'signing-submit', 'signing-view'
-- (in addition to existing auth-related actions)
--
-- Rate limits:
--   signing-get:    10 requests/minute
--   signing-submit:  5 requests/minute
--   signing-view:   20 requests/minute
```

### Contacts

`forms` was dropped (migration `20261213200000_drop_unused_tables.sql`) after the Forms feature was removed on 2026-12-10. `proposals.form_id` stays as a plain column with no foreign key.

```
contacts
├── id (uuid, PK)
├── organization_id (FK)
├── full_name
├── emails (text[] - array of emails; may be empty since push 1)
├── phones (JSONB - array of {number, type})
├── company_name
├── contact_type ('Customer' | 'Vendor' | 'Lead' | etc.)
├── is_in_organization (boolean)
└── created_at, updated_at
```

### Products

**There is no products table or product catalog.** The catalog hierarchy was removed
first, then the flat `products` list (dropped in `20261210200000_drop_products.sql`).
Quote lines live on `proposal_lines`; CET, Giza, 2020 and ProjectMatrix resolve part
numbers and list price before a specification reaches this app.

### Back Office (Companies, Attachments, Delivery, Install)

Companies, `contacts.company_id`, attachments and `allocate_document_number` ship with the
proposal flow in `20261201000000_proposal_foundations.sql` (push 1); the rest is
`20261204100000_back_office.sql` (push 2), without ordering (design §19). Feature guide: [BACK_OFFICE.md](../features/BACK_OFFICE.md).

Foundation tables for dealer back-office operations. `contacts` model people;
`companies` is the account a dealer sells to, because an invoice cannot be
addressed to a person's name alone.

There is deliberately **no matching table for who you buy from**, and no
ordering at all: dealers place orders in each manufacturer's own portal.

```
companies                          (who you sell to)
├── id (uuid, PK)
├── organization_id (FK)
├── name, legal_name
├── company_type ('Customer' | 'Prospect' | 'Partner' | 'Other')
├── billing_address_* (line1, line2, city, state, postal_code, country)
├── shipping_address_* (falls back to billing when unset)
├── payment_terms, tax_exempt, tax_exempt_certificate, default_tax_rate
├── primary_contact_id (FK → contacts)
├── external_accounting_id (customer id in QuickBooks)
├── is_active (boolean - deactivate rather than delete)
└── created_by, created_at, updated_at

attachments                        (polymorphic file attachments)
├── id (uuid, PK)
├── organization_id (FK)
├── entity_type ('project' | 'proposal' | 'company' | 'receipt' | 'site_visit' | 'punch_item';
│                 production's older values stay allowed until supabase/cleanup)
├── entity_id (uuid, NO foreign key - polymorphic)
├── document_type ('packing_slip' | 'bill_of_lading' | 'damage_photo' | ...)
├── file_name, file_path, file_size, file_type
├── description
└── uploaded_by, created_at, updated_at
```

```
receipts / receipt_lines           (what was counted onto the job)
├── receipts: project_id (FK, NOT NULL), shipment_id (FK, nullable), received_date, carrier, BOL
└── receipt_lines: description, quantity (usable), quantity_damaged, damage_notes, proposal_line_id

site_visits / site_visit_lines     (install and other visits to the site)
├── site_visits: project_id (FK, NOT NULL), work_type, status, crew_id XOR subcontractor_name,
│                scheduled_start/end, site_*, access_notes
│   EXCLUDE (crew_id, tstzrange) — a crew cannot be double-booked
└── site_visit_lines: description, quantity, completed_quantity, proposal_line_id

crews                              (one row per person; size > 1 is an older group; name, crew_type, person_cost per cost_unit day/hour; hourly_cost is the old, unconfirmed cost; admin-only writes)

change_orders                      (events on a won proposal, design §20; ships in push 1)
├── proposal_id (composite FK to proposals), from_version_id, to_version_id (FKs to proposal_versions)
├── status ('open' | 'sent' | 'signed' | 'declined'), responded_at required once answered
├── cost_delta_cents, sell_delta_cents (bigint)
└── project_id, sell_delta, cost_delta (nullable; project-only change orders)

project_notes                      (pinned notes for the next person)
project_changes                    (status / priority / due date edits; trigger-written, read-only to members)
```

All `*_lines.proposal_line_id` are nullable composite FKs to `proposal_lines` (ON DELETE SET NULL),
added at the end of the back-office migration. Lines are free
text: `description text NOT NULL`, `quantity numeric NOT NULL`.

**Same-organization guards.** Every back-office reference is a composite FK on
`(id, organization_id)` (`projects_id_org_key`, `crews_id_org_key`,
`shipments_id_org_key`, `receipts_id_org_key`, `site_visits_id_org_key`,
`proposal_lines_id_org_key`), so a row cannot point at another organization's job,
crew, shipment, receipt, site visit or proposal line even through the SECURITY
INVOKER RPCs (FK checks ignore RLS). `receipts (shipment_id, project_id)` →
`shipments (id, project_id)` keeps a receipt on the same job as its shipment.
`change_orders (from_version_id | to_version_id, proposal_id)` → `proposal_versions (id,
proposal_id)` keeps versions on the change order's own proposal, and a CHECK requires
`proposal_id` whenever a version is set. The crew double-booking exclusion is keyed
on `(organization_id, crew_id)`.

Views (all `security_invoker`): `shipment_progress` (manifest vs counted,
`awaiting_receipt`), `site_visit_schedule`, `project_activity` (notes,
shipments, deliveries, change orders, finished site visits, `project_changes`,
project created), `project_progress`
(shipped / received / damaged / installed summed from the lines, open change
orders, open tasks by the `done` slug, `shipments_open` (neither delivered nor
received), `site_visit_count`, `site_visits_open`, and `stage`: Won → Awaiting delivery →
Receiving → Installing → Ready to bill).

Functions: `create_shipment_with_lines`, `create_receipt_with_lines`,
`create_site_visit_with_lines`, `complete_site_visit` (SECURITY INVOKER),
`allocate_document_number` (SECURITY DEFINER, membership-checked).

**Attachment caveat.** `entity_id` carries no foreign key — that is the cost of
a polymorphic table. Deleting a parent row must clean up here explicitly via
`deleteAttachmentsForEntity()`; nothing cascades on its own.

**`project_attachments` is copied, not yet dropped.** Push 2 copies it into `attachments`
(`entity_type = 'project'`); `supabase/cleanup/` drops it once the new frontend is live. Legacy rows keep their original storage
paths; no files moved.

### Shipments & Carrier Tracking

Between "it shipped" and "it is on site". Recorded from a vendor's ship notice,
then watched by a tracking provider.

```
shipments                          (freight in motion)
├── id (uuid, PK)
├── organization_id (FK), project_id (FK, NOT NULL)
│
│   -- entered by a human
├── carrier_code (normalized slug), carrier_name (as the paperwork names them)
├── tracking_number (parcel), pro_number (LTL), bill_of_lading, service_level
├── ship_date, piece_count, weight_lbs, notes
│
│   -- observed; written ONLY by apply_tracking_update (service_role)
├── tracking_status ('pending' | 'info_received' | 'in_transit' |
│                    'out_for_delivery' | 'available_for_pickup' |
│                    'attempt_failed' | 'delivered' | 'exception' |
│                    'expired' | 'unknown')
├── tracking_status_detail (the carrier's own words, kept verbatim)
├── tracking_location, estimated_delivery_date, delivered_at
├── tracking_provider ('aftership' | 'easypost' | 'manual')
├── provider_tracking_id, last_checked_at, tracking_error, tracking_active
├── delivery_recorded_by (FK auth.users)  -- set only by mark_manual_delivery
└── created_by, created_at, updated_at

shipment_lines                     (what the vendor SAYS is on the truck)
├── shipment_id (FK), description, quantity (> 0)
└── proposal_line_id (FK proposal_lines, nullable)

shipment_tracking_events           (carrier scans, append-only)
├── shipment_id (FK), occurred_at, status, message, location
├── checkpoint_key (dedup identity)   UNIQUE (shipment_id, checkpoint_key)
└── raw (jsonb — the provider's full payload, unread until needed)

receipts.shipment_id (FK, nullable)   -- closes the loop
```

**Carrier status is never typeable.** `apply_tracking_update` is
`SECURITY DEFINER`, granted to `service_role`, and explicitly **revoked from
`authenticated`**. `shipment_tracking_events` has a SELECT policy and no INSERT,
UPDATE, or DELETE policy. A scan history a dealer can edit is worth nothing in a
freight claim.

The UPDATE policy on `shipments` is column-blind, so that rule is enforced by
the `guard_observed_tracking` trigger: an UPDATE arriving as `authenticated`
that changes `tracking_status`, `tracking_status_detail`, `tracking_location`,
`delivered_at`, `delivery_recorded_by`, `last_checked_at`, `tracking_error`,
`provider_tracking_id`, or `tracking_provider` is rejected outright. Identifiers
(PRO, tracking number, BOL, dates, piece count, notes, `tracking_active`) stay
freely editable. `SECURITY DEFINER` functions run as the owner and are exempt by
construction, which is exactly the intended set of doors.

**One door through it: `mark_manual_delivery(p_shipment_id, p_delivered_at)`.**
A carrier with no API — own truck, white-glove agent — has nobody to ask, so its
shipment would otherwise sit at `pending` for life: `uncounted` keys off
`delivered`, meaning the deliveries a dealer controls most directly were the
only ones that could never raise it, and one given an ETA went `late` the day
after and stayed there. The function is `authenticated`-callable, checks
membership, and **refuses on any shipment whose `tracking_provider` is not
`manual`**. Who asserted it lands in `delivery_recorded_by`, so a status that
came from a human stays distinguishable from one that came from a scan. Pass
`NULL` to undo.

It is deliberately not a general status setter. `in_transit` on an own truck is
a field somebody has to remember to keep current, and the attention rules read a
stale status as fact — delivery is one terminal assertion, made once, by the
person who already knows.

**`delivered` is not received.** The carrier saying "Delivered" means the truck
stopped; it does not mean anyone counted what came off it. The
`shipment_progress` view exposes `awaiting_receipt` and waits for a receipt.

**Idempotency.** Providers replay their entire checkpoint history on every poll
and retry webhooks, so `apply_tracking_update` is safe to run twice with the
same payload: `checkpoint_key` deduplicates the scans and the row update is a
straight overwrite. An `{"error": ...}` payload moves `last_checked_at` and
records the message *without* touching the observed status — a failed lookup
means we do not know where the freight is, not that it stopped moving.

**Two identifiers, not one.** Parcel answers to a tracking number; LTL answers
to a PRO. Both are stored, both are uniquely indexed per org and carrier, and
lookups prefer the PRO. The `shipments_identifiable` CHECK requires one of them
except when `tracking_provider = 'manual'` — an own truck has no number to give.

**Polling** is `shipments_due_for_tracking(p_limit)` (service role only), with a
per-status cadence from 1 hour for out-for-delivery to 24 hours for delivered.
It stops once nothing is uncounted, 14 days after delivery, or on `expired`.
Driven hourly by `invoke_refresh_shipment_tracking()` via pg_cron.

### Subscriptions & Billing

```
subscriptions
├── id (uuid, PK)
├── organization_id (FK)
├── stripe_customer_id
├── stripe_subscription_id
├── stripe_subscription_status
├── current_period_start, current_period_end
├── has_payment_method (boolean)
├── is_active (boolean)
├── access_blocked (boolean)
├── trial_ends_at
└── created_at, updated_at
```

### Notifications

```
notifications
├── id (uuid, PK)
├── organization_id (FK)
├── user_id (FK → profiles)
├── type (text - notification type; CHECK notifications_type_check, incl. shipment_update)
├── title, message
├── data (JSONB - additional context)
├── read_at
└── created_at
    (trigger shipment_status_notify on shipments writes shipment_update rows)

notification_preferences
├── id (uuid, PK)
├── user_id (FK)
├── organization_id (FK)
├── email_enabled (boolean)
├── email_on_signature_sent (boolean)
├── ... (per-type toggles)
└── created_at, updated_at

notification_retry_queue
├── id (uuid, PK)
├── notification_type
├── payload (JSONB)
├── retry_count
├── next_retry_at
├── last_error
└── created_at
```

## Proposal quoting

Migrations `20261202000000_proposal_quoting.sql` onward (push 1). The quoting flow's proposals are rows of the
existing `proposals` table; nothing on production is renamed or dropped. Money is bigint cents. Child rows
cascade on proposal delete. Design: `docs/superpowers/specs/2026-12-02-bid-quoting-design.md` §9.

| Table | Purpose |
|-------|---------|
| `proposals` (new columns) | `contact_id`, `company_id` (CRM links), `due_date`, `current_version_id`, `won_variation_id`. Quoting-flow rows have `flow = 'quote'` (new column, `'legacy'` by default; `proposal_source` stays the legacy lead source) and use the existing number series, `project_name`, `job_location` and statuses `Draft/Submitted/Won/Rejected` (`archived` is the existing boolean). `client_name` / `client_company` are a display copy filled by trigger from the contact and company. A project links back through the existing `projects.proposal_id` |
| `proposal_files` | Parse result for an uploaded quote file (the file is an `attachments` row, entity_type `proposal`). `sha256` unique per proposal for non-failed rows; `usage` holds AI call costs. Not `proposal_documents`, an older table |
| `proposal_variations` | Alternatives within a proposal (e.g. fabric vs glass) |
| `proposal_lines` | Extracted or dealer-added cost lines. Category includes `tax`; `added_by_dealer` marks dealer-typed costs; `line_no` is the row's place in its quote (order by `created_at, line_no, id`) |
| `proposal_versions` | Immutable pricing history (snapshot, ops, totals); unique `(proposal_id, number)`. Not the engine's `proposal_renders` |
| `proposal_messages` | Pricing chat, with proposed ops and applied/rejected state; a suggestion stores `base_version_id` (FK `(base_version_id, proposal_id)` → `proposal_versions`) and `proposed_totals` so Apply can refuse a stale one. `variation_id` is the variation it was about (FK with `proposal_id`); `then_wording` is a wording change to make once the price is applied |
| `change_orders` | See Back Office above; ships with push 1 |
| `product_type_packs` | Labor methods, CSI sections, exclusions. `organization_id` NULL = system pack (4 seeded: operable_wall, demountable_wall, glass_front, furniture) |
| `ai_prompts` | Dashboard, proposal-style and document prompts: who (`user_id`, plus `user_name` kept for deleted accounts), `surface`, prompt, reply, `failed`. A `document` prompt also has `proposal_id`, `variation_id` and `render_id` (the `proposal_renders` row it made; null = no change), both tied to the same org and proposal. Owner/Admin read; members read `document` rows only; only the service role writes |
| `ai_actions` | Each change the AI proposed for a prompt: type, summary, params, `state` (proposed → confirmed → done or failed; or cancelled), `changes` as "Field: old → new" lines, and the proposal it changed. Moved on only by `decide_ai_action()`, by the person who prompted |

Tenant guards (`20261202000001`): `proposals_id_org_key (id, organization_id)`; children use composite FKs
`(proposal_id, organization_id)` to `proposals` (and `(variation_id, organization_id)` to `proposal_variations`);
trigger `proposals_customer_refs` (BEFORE INSERT or UPDATE OF contact_id, company_id, organization_id) rejects a
contact or company from another org and copies their names into `client_name` / `client_company`.

`find_or_create_customer(org, name, email, company) → (contact_id, company_id, ambiguous, matches)`: the one way a
typed customer becomes CRM rows (create flow and the assistant's create action). Company by `lower(btrim(name))`,
else created. Contact: an email matches any of a contact's emails (case-insensitive); otherwise the full name
(trimmed, case-insensitive), within the given company when there is one; when an email was given, only contacts with no email count (the
email is added to the one linked; a same-name contact with another email is a different person). One name match links it; none creates a
contact (with or without an email); two or more create a new one and return `ambiguous = true, matches = n`, which
the caller shows ("There are 2 John Smiths. I made a new one; merge if it's the same person."). A linked contact with
no company gets the company. Push 1 drops `contacts_emails_not_empty`, so `emails` may be empty. Invoker rights plus a
membership check; serialized per org with an advisory lock. Tests: `supabase/scripts/verify_proposal_quoting.sql` (rolled back; local or a scratch copy only).


`proposal_messages.reply_to` links an answer to its prompt. `list_ai_activity()` is the company feed
(Owner/Admin); `proposal_ai_history()` is one proposal's, for any active member, without dashboard prompts.

Also: `proposal_ai_usage` + `call`; `change_orders.from_version_id` / `to_version_id` → `proposal_versions`.

Lock (design §21): `proposal_lock_guard()` triggers on `proposal_lines`, `proposal_files`, `proposal_variations` and
`proposal_versions` refuse any insert, update or delete with "This proposal is locked (won/rejected)." while
`proposal_is_locked(p)`: a `flow = 'quote'` proposal that is `Rejected`, or `Won` / `Paid` with no `open` change
order. An UPDATE checks both the old and new proposal, and those rows can't change `proposal_id` at all; an ON DELETE
SET NULL cascade (it runs inside the FK trigger, `pg_trigger_depth() > 1`, and only nulls a reference such as
`created_by` or `attachment_id`) passes, so deleting a user, attachment or profile still works; a direct UPDATE
doing the same is refused. `change_orders` with a `proposal_id` can only be created, re-pointed or
reopened on a `Won` proposal. `proposals_status_guard` (BEFORE UPDATE OF status, flow): a quote proposal leaves
`Won`, `Paid` or `Rejected` only while a change order is open (Won → Paid is allowed: it stays locked) and no proposal's
`flow` ever changes after insert. Legacy proposals are not constrained. Deleting a proposal still cascades.

Send and sign (`20261206400000`): a send is a `proposal_signing_tokens` row pinned to a version, variation, document and
total. The references are `(x_id, proposal_id)` composite FKs, so they stay inside the proposal. A sent version,
variation or document can't be deleted on its own; deleting the proposal removes everything. Two service-role-only
functions do the writes, each locking the proposal, then its links:

- `record_quote_send(p jsonb) → (token_id, access_token, is_new)`: Draft/Submitted and the current version only; raises if
  the document isn't that version and variation's, or `total_cents` isn't its `sellCents` in the version's `totals`. The
  same document to the same customer returns their open link (`is_new = false`). Otherwise it revokes links on other
  versions and that customer's earlier link for the variation, and adds the new one. Either way the proposal ends `Submitted`.
- `accept_quote_signature(p jsonb) → 'ok' | 'already_signed' | 'revoked' | 'expired' | 'closed'`: `ok` stores the signature,
  sets `Won`, `won_variation_id`, `current_version_id` and `total_value` to what was signed, and revokes the other open
  links. Anything else writes nothing (`closed` = the proposal isn't `Submitted`). Moving a proposal back to Draft leaves
  its links open but `closed` to signing until it is sent again.

Two triggers on `proposal_signing_tokens`. `proposal_signing_tokens_rules`, for every role: a link on a quote proposal has
all four pinned fields and one on a legacy proposal has none, and a quote link never leaves `Revoked`, `Signed` or
`Expired`. `proposal_signing_tokens_quote_guard`, for members' direct writes (its `WHEN` tests `current_user`): on a quote
proposal they can't insert a link, and can only set an open one to `Revoked` or change its reminder fields. Legacy links
change as before. Tests: `supabase/scripts/verify_send_and_sign.sql`.

RLS: `proposals` keeps its production policies. `proposal_variations`, `proposal_lines` -
members select/insert/update, Owner/Admin delete. `proposal_files` - members select only (inserts via service
role); edits go through SECURITY DEFINER RPCs `accept_proposal_file_difference(doc, reason)` and
`set_proposal_file_kind(doc, kind)`, which check membership. `proposal_versions`, `proposal_messages` - members
select only (written by functions). `product_type_packs` - select when system or own org; Owner/Admin manage
own-org rows.

Production triggers on `proposals` that fire for quoting-flow rows: `normalize_proposal_status` (capitalises),
`track_proposal_initial_status` (logs the first status), `on_proposal_status_update` (logs transitions, stamps
`submitted_at` / `won_at` / `rejected_at`), `trigger_sync_project_on_proposal_status_change` (Won → other deletes
the project). All behave the same for both kinds of row.

## Key Database Triggers

| Trigger | Table | Purpose |
|---------|-------|---------|
| `handle_user_deletion` | profiles | Cleanup on user delete |
| `update_proposal_creator_name_on_profile_change` | profiles | Sync name changes to proposals |
| `handle_updated_at` | multiple | Auto-update `updated_at` timestamp |
| `create_project_on_won` | proposals | Auto-create project when proposal wins |

## Indexes

Standard indexes on all tables:
- `organization_id` - Multi-tenant queries
- `created_at` - Sorting and pagination
- Foreign key columns

Notable indexes:
- `idx_profiles_email` - Unique btree on `profiles.email` for fast signup email lookups

## RLS Patterns

See [SECURITY.md](./SECURITY.md) for comprehensive RLS documentation.

## Key Files

- `supabase/migrations/` - All database migrations
- `supabase/migrations/05_essential_functions.sql` - RLS helper functions
- `src/integrations/supabase/types.ts` - Generated TypeScript types
