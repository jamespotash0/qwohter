# Back Office (Division 10 quoting)

What happens after a proposal is won: delivery, install, change orders and
billing, all hanging off the project (the "job"). Scope per design §19/§20
(`docs/superpowers/specs/2026-12-02-bid-quoting-design.md`).

> **No ordering.** Dealers place orders in each manufacturer's own portal.
> There are no sales orders, manufacturer POs, acknowledgments, variance
> queues, observed discount rates or spec-revision imports in this system —
> they were removed on 2026-12-03 before ever reaching production.

```
won proposal ──► project (job)   (made by the database when a quote proposal is won: in the editor, from the list or by signature)
                   ├── shipments ──► shipment_lines            (what the vendor says is on the truck)
                   │       └── shipment_tracking_events        (carrier scans, observed)
                   ├── receipts ──► receipt_lines              (what was counted; damage beside it)
                   ├── site_visits ──► site_visit_lines        (install visits, crew or subcontractor)
                   ├── change_orders                           (events on the won proposal)
                   ├── project_notes, attachments, tasks, payment jobs
                   └── project_progress / project_activity     (derived views)
```

Lines on shipments, receipts and site visits are **free text**
(`description`, `quantity`) with an optional `proposal_line_id` pointing at the won
proposal's `proposal_lines`. A project reaches its proposal through `projects.proposal_id`;
the UI does not offer to pick from proposal lines yet.

---

## The job, in the project window

The project board's window (`src/components/features/board/ProjectBoardOverlay.tsx`, right column
`ProjectOverview.tsx`; panels in `src/components/features/projects/job/`). There is no separate page:
`/projects/:projectId` redirects to `/project-board?project=<id>&tab=<tab>`, mapping the old `?view=`.

The right column shows the stage from `project_progress.stage`, derived from evidence rather
than typed, with the stage's primary action. Stages, latest-happened wins:

| Stage | Reached when | Tab | Primary action |
|-------|--------------|-------|----------------|
| Won | nothing shipped yet | Deliveries | Add shipment |
| Awaiting delivery | a shipment exists | Deliveries | Receive delivery |
| Receiving | a receipt exists | Deliveries | Schedule crew |
| Installing | a site visit is Scheduled / In Progress, or one is Complete | Site work | Schedule crew |
| Ready to bill | every non-cancelled site visit is Complete | Payments | Create billing schedule (opens Payments) |

`stages.ts` mirrors the view's CASE; change both together. The header shows
shipped / received / damaged / installed counts (`jobTiles`), summed from the
lines, plus an attention line for damage and open change orders (`jobAttention`).
Aux views: Activity, Tasks, Changes, Files. The open panel lives in `?view=`.

---

## Shipments and carrier tracking

A dealer closes the three-to-six week hole between "it shipped" and "it is on
site" by phone. Shipments close it.

**A shipment is not a receipt.** A carrier's "Delivered" means the truck
stopped; it does not mean anyone counted what came off it. A `delivered`
status raises `shipment_progress.awaiting_receipt` and waits for a person.

**Observed vs. entered.** People write carrier, numbers, ship date, pieces,
notes and the manifest. Only `apply_tracking_update` (service role) writes
`tracking_status`, ETA, location, `delivered_at`, `last_checked_at`; the
`guard_observed_tracking` trigger rejects browser edits to those columns.
`shipment_tracking_events` is read-only for users.

**Own truck / delivery agent** (`tracking_provider = 'manual'`) has nobody to
ask: no number required, never polled, and `mark_manual_delivery()` is the one
sanctioned hand-written status (records `delivery_recorded_by`; NULL undoes).

**Freight identity is two numbers.** Parcel has a tracking number; LTL has a
PRO number (what the freight line's API answers to) and a bill of lading.
**Add tracking** takes several tracking numbers at once (one per line); each becomes its own
tracked shipment, with the PRO, bill of lading and manifest on the first.

**One Deliveries list.** The project window's Deliveries tab (`DeliveriesPanel`) shows every shipment
with its live status and how much of it has been counted, a Receive button per shipment, and below
it anything received without tracking.

**Provider** is pluggable (`TRACKING_PROVIDER`; adapters in
`supabase/functions/_shared/tracking/`), AfterShip by default.

**Polling.** `shipments_due_for_tracking()` is the work queue with a per-status
cadence (1 h out for delivery … 24 h delivered, for 14 days); stops once every
shipped unit has been counted or the number expires. pg_cron calls
`refresh-shipment-tracking` hourly.

**What needs a human** (`describeTracking()` in `src/lib/tracking/status.ts`),
worst first: exception, uncounted (delivered, no receipt), late, unreachable.

---

## Receiving

`receipts` (+ `receipt_lines`) record a delivery on the job, optionally against
the shipment it came off (`receipts.shipment_id`). Receiving a tracked shipment
pre-fills its manifest.

**Damaged product is not received.** `receipt_lines.quantity` is usable
product; `quantity_damaged` sits beside it and is still owed. Damage feeds the
header warning and the Receiving badge — a freight claim window is measured in
days.

---

## Site visits and scheduling

`site_visits` (+ `site_visit_lines`) — install, delivery, punch, service and
pickup visits, performed by **either** a crew **or** a named subcontractor
(CHECK). Lines are optional; a punch visit may have none.

- **A crew cannot be in two places at once**: exclusion constraint
  `site_visits_no_crew_double_booking` over the scheduled range (Cancelled
  releases the slot). Surfaced as `CrewDoubleBookedError`.
- A `Scheduled` site visit needs start, end and a performer; `Draft` holds
  incomplete ones.
- `access_notes` (dock hours, elevator, COI) is first-class.
- `complete_site_visit()` sets completed quantities (planned by default) and
  marks it Complete in one call.

Scheduling happens on `/calendar` (`/schedule` redirects there): site visits and
shipment ETAs are layers beside proposals, reminders, tasks and events; click a
delivery → **Assign crew** to open the site visit dialog on that job.
`site_visit_schedule` is the view behind it. Crew members live in **Settings › Crew**, one `crews` row per
person (`person_cost` is their burdened cost per `cost_unit`, day or hour; admin-only writes). A row with `size` > 1 is an
older group. One with only the older `hourly_cost` shows **Confirm** until someone enters the cost for one person.

---

## Change orders

Design §20: a change order is an **event** on a won proposal, not a proposal status
(`proposals.status` has no `change_order`). It starts a new version from the signed
one and is revised like any version.

On a quote proposal it works from the editor (`ChangeOrder.tsx`), through two database functions:

- **Start change order** (`start_change_order`, in the Won menu and where the message box was): logs what changes and who asked, keeps
  `from_version_id`, and puts the live lines and variations back to the version in force. The proposal then works like a draft, except
  that it stays Won and can't be sent. One at a time.
- **Approve** (`finish_change_order`): for when the customer has agreed. The applied version becomes the contract: `proposals.total_value`,
  `to_version_id` and the sell and cost deltas are saved, and the proposal locks again.
- **Discard**: the version it started from is back in force. The other version stays in the list.

Until it's approved, every list and chart keeps the contract price (`withQuoteDetails`; Apply leaves `total_value` alone on a won job).
A billing schedule that already exists keeps its own contract total, so change it on the job if the price moved.
The customer can't sign a change order online yet: download the PDF and send it.

`change_orders`: `proposal_id`, `from_version_id`, `to_version_id`, `cost_delta_cents` / `sell_delta_cents`, status
`open → sent → signed | declined` (shown as Approved and Discarded for these; `responded_at` required once answered). The job's Changes
panel lists them read-only with a link to the proposal. **Log a change** there still makes a project-only one, with `project_id`,
`sell_delta` and `cost_delta` typed by hand.

---

## Billing handoff

`BillingHandoff` offers a milestone schedule (deposit on signing, on delivery,
final on completion) — `src/lib/billing/milestones.ts`:

| Milestone | Reached when |
|-----------|--------------|
| `signed` ("Won / signed") | the project's proposal has a `proposal_signatures` row or is `Won` (hand-marked, no e-signature) |
| `delivered` | anything received |
| `installed` ("First install visit complete") | quantity on a completed site visit |
| `complete` | every non-cancelled site visit complete; with no site visits, every shipment delivered or received; never with neither |

The default contract value is the won proposal's total. A $0 total doesn't block creating the schedule; set the contract total on it afterwards.

---

## Accounts, attachments, numbering

- **`companies`** — who you sell to (bill-to, ship-to, terms, tax status).
  `contacts.company_id` links a person. No vendor address book.
- **`attachments`** — polymorphic (`entity_type` project / proposal / company /
  receipt / site_visit / punch_item; `document_type` packing slip, BOL,
  damage photo, …). `entity_id` has no FK: deleting a parent must call
  `deleteAttachmentsForEntity()`. Private `projects-attachments` bucket, signed
  URLs. `project_attachments` is copied in by the back-office migration and dropped later by `supabase/cleanup/`. Delete (and editing
  someone else's description) is limited to the uploader or Owner/Admin —
  narrower than the old "any member" rule, because a damage photo is evidence
  in a freight claim.
- **`allocate_document_number(org, type)`** — atomic counter; formatting stays
  in `numberingConfigService`.
- **`project_notes`**, **`project_activity`** (notes + shipments, deliveries,
  change orders, finished site visits, derived not copied; plus
  `project_changes`, the trigger-written log of status, priority and due date
  edits, and the project's creation).

---

## Deploying

Production steps (backup, catalog export, migration order, functions):
[DEPLOY_BID_QUOTING.md](../guides/DEPLOY_BID_QUOTING.md).

## Key files

| Concern | Files |
|---------|-------|
| Migration | `supabase/migrations/20261204100000_back_office.sql` (push 2); companies, attachments and numbering in `20261201000000_proposal_foundations.sql` and `change_orders` in `20261202000000_proposal_quoting.sql` (push 1) |
| Project window | `src/components/features/board/ProjectBoardOverlay.tsx`, `ProjectOverview.tsx`, `src/components/features/projects/job/` |
| Primitives | `src/components/common/backoffice/` (`stages.ts`, `tones.ts`, `StageRail`, …) |
| Shipments | `src/services/shipmentsService.ts`, `src/hooks/queries/useShipments.ts`, `src/lib/tracking/` |
| Delivery UI | `src/components/features/delivery/` (`ShipmentDialog`, `ShipmentsPanel`, `TrackingTimeline`, `ReceiveDialog`, `LineEntries`) |
| Receiving | `src/services/receiptsService.ts`, `src/hooks/queries/useReceipts.ts` |
| Site visits | `src/services/workOrdersService.ts`, `src/hooks/queries/useWorkOrders.ts`, `WorkOrderDialog`, `CompleteWorkOrderDialog` |
| Hub | `src/services/projectHubService.ts`, `ChangeOrdersPanel`, `ProjectActivityFeed`, `BillingHandoff` |
| Tracking functions | `supabase/functions/track-shipment/`, `refresh-shipment-tracking/`, `tracking-webhook/` |
| Tests | `src/test/lib/jobModel.test.ts`, `tracking.test.ts`, `billingMilestones.test.ts` |

## Known constraints

- Line tenant guard: `*_lines.proposal_line_id` is a same-org FK; nothing yet checks the
  line belongs to the job's own proposal. Add when the UI picks proposal lines.
