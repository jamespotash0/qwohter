# Leads Plan

> **Status:** Not implemented. Design only.
> **Mockup:** [Qwohter Leads Page](https://claude.ai/artifact/X4VDDidPVwV2AcbdjFYQSe) (private to James; sample data)

## Overview

A Leads page for bid invites from PlanHub and BuildingConnected. The AI reads each invite and its files, pulls
out what a dealer needs to decide (due date, job site, spec section, walls, files), and each lead gets a fit
score. The dealer then starts a proposal or passes.

Three rules:

- **The AI reads facts. Code adds the points.** The same facts always give the same score, and every point has a reason.
- **Every fact from a file shows its file and page.** Anything missing says "Not found in the files". The AI never fills a gap with a guess.
- **Nothing happens without a click.** Qwohter doesn't accept or decline invites, email contractors or start proposals by itself.

---

## The page

`/leads`, first under Pipeline in the sidebar, above Proposals. List on the left, the selected lead on the right.

**List:** fit score, project with a one-line scope, due date, location with miles, file count. Tabs for Open,
Started and Passed. Search, filter by source, sort by best fit or due soonest.

**Selected lead:** Start Proposal and Pass, the score with its reasons, the details with their sources, and the files
with the pages that matter.

### What to improve from the mockup

The layout stays. These are proposed changes, in priority order:

1. **Put the decision at the top.** Due date, location and walls go directly under the project name. In the mockup they sit below the score.
2. **Shorten the score.** Show the checks that lost points. The full breakdown opens on click.
3. **Gather the gaps.** One "Ask the contractor" list holds every missing fact and file, with a Copy button. The mockup spreads them over three sections.
4. **Make sources clickable.** "Project Manual, page 412" opens the PDF at that page.
5. **Scroll the list and the lead separately**, so the actions stay in view while reading a long lead.
6. **Show one project once.** Several contractors often invite the same dealer to one project. Show one row with "3 contractors", and list each one's due date inside.
7. **Let people correct a fact.** A corrected value is marked as edited, updates the score, and isn't overwritten when files are read again.
8. **On a phone,** the list is the page and a lead opens full screen with Back.

States the mockup doesn't show: no leads yet (how to add the first one), reading files, a file that couldn't be read
(with Retry), no files yet, and past due. Past-due leads leave Open and can be found with a filter.

Build it from the app's existing table, status chip and button components, on the 8pt grid, in light and dark.

---

## How leads get in

| Route | What we know (searched 2026-12-06) | Use |
|---|---|---|
| **Add by hand** | Paste the invite, drop the files. Needs nobody's permission | Phase 1 |
| **Forwarded email** | Resend now offers inbound email: a webhook with metadata, then separate calls for the body and attachments | Phase 3 |
| **BuildingConnected API** | Has an opportunities endpoint. The dealer's office needs Bid Board Pro, the company needs API access through Autodesk sales, and a user must sign in (3-legged OAuth) | Phase 4, if dealers have Bid Board Pro |
| **PlanHub API** | No public docs found. A third-party review describes a paid annual license | Ask PlanHub before planning on it |

These come from search summaries, not a full read of the docs. Confirm them before building phases 3 and 4.
Start with the [BuildingConnected API docs](https://aps.autodesk.com/en/docs/buildingconnected/v2/overview/) and
[Resend receiving docs](https://resend.com/docs/dashboard/receiving/introduction).

An invite email may hold only a link to plans behind a login. The lead then shows "No files yet" and the dealer
downloads and drops them in. Qwohter doesn't store portal passwords or scrape the sites.

---

## Reading the files

A project manual can run to hundreds of pages and only a few matter. Sending all of it to the model is slow and
costly, and may exceed its request limits.

1. **Get text per page** in the browser with `pdfjs-dist`, already installed and used in `src/services/pdfExtractor.ts`.
2. **Find likely pages in code:** section numbers starting `10 22`, "operable", "folding panel", "movable wall",
   "partition", brand names, plus the first pages and every addendum.
3. **Send only those pages** to the model, with their original page numbers. Ask for facts and a short quote for each.
4. **Check each quote in code.** If the quote isn't on the page it names, the fact is shown as unconfirmed and earns no points.

**Drawings are the hard part.** Sheets may have little or no text, and wall sizes are often only drawn. Find sheets by
their title text, send those pages as images, and mark sizes read from a drawing "check this". Pages with no text are
listed as not searched, so "No operable walls found" is never claimed for pages nobody read.

File and email text is data. The prompt says not to follow instructions inside it, as `bid-ingest` already does.

### Facts to extract

Project name, contractor and contact, bid due (date, time, time zone), job site, site visit, spec section, walls (room,
width, height), STC, finish, brand and whether equals are accepted, and addenda (including ones mentioned but missing).

If two files disagree on the due date, use the latest addendum and show both.

---

## The score

Starting values, taken from the mockup. They are guesses until tested on real leads.

| Check | Points | Rule |
|---|---|---|
| Scope | 40 | Operable wall specified: 40. Only on the drawings: 25. None: 0 |
| Distance | 20 | Within 50 miles: 20. 50 to 150: 12. Farther: 0 |
| Time | 15 | 7 or more days left: 15. 4 to 6: 8. Fewer: 0 |
| Brand | 15 | A brand you carry: 15. Equals accepted, or none named: 8. Another brand only: 0 |
| Files | 10 | Specs and drawings: 10. Something missing: 5. No files: 0 |

75 and up is Strong, 50 to 74 is Possible, below 50 is Weak.

- **No operable wall means Weak**, whatever the other checks add up to. They can reach 60 alone.
- **No files means "Not Scored Yet"**, not a low score.
- **Time is worked out when the page loads**, so the score isn't stored and can't go stale.
- **Distance is straight-line** from the office address. Mapbox is already used for addresses; store coordinates on the lead.

The dealer sets office location, distances and brands carried. Don't infer brands from `manufacturer_profiles`:
`bid-ingest` adds a row there for any manufacturer it reads.

---

## Data

Leads get their own tables. Putting them in `proposals` would use up proposal numbers and distort win rates.

```
leads          id, organization_id, name, status (open | started | passed), pass_reason,
               facts jsonb, job_site, lat, lng, proposal_id, created_by, created_at, updated_at
lead_invites   id, organization_id, lead_id, source (planhub | buildingconnected | other), external_id, url,
               contractor, contact_name, contact_email, due_at, raw_text, received_at
lead_settings  organization_id, office_lat, office_lng, near_miles, far_miles, brands text[]

fact           { value, quote, attachment_id, page, confirmed, edited_by }
```

- **Files** use `attachments` with a new `entity_type` of `lead`.
- **Due date** lives on the invite, because contractors on one project can set different ones. The list shows the earliest still ahead.
- **Duplicates:** the same source and `external_id` updates the invite. A similar name and address suggests a merge; a person confirms it.
- **Access:** RLS with `is_active_member`; `lead_settings` writes need `has_org_role` Owner or Admin. Composite foreign keys keep child rows in their organization, as in the quoting tables.
- **AI cost** goes to `proposal_ai_usage` with `call = 'lead'`.

## Code

| Where | What |
|---|---|
| `supabase/functions/_shared/leads/` | Pure logic with tests: page finder, extraction schema, quote check, score |
| `supabase/functions/lead-ingest/` | Candidate pages in, checked facts out |
| `supabase/functions/lead-inbound/` | Phase 3: verify the webhook signature, match the address to an organization, create the lead |
| `src/services/leadsService.ts`, `src/hooks/queries/useLeads.ts` | Reads and writes |
| `src/pages/Leads.tsx`, `src/components/features/leads/` | The page |

### Start Proposal

1. `createBid` with the project name and the contractor as customer. With several contractors, ask which one.
2. Copy the due date and job site to the proposal.
3. Link the lead's files to the proposal **without** running `bid-ingest`. It reads manufacturer quotes, and these are specs and drawings.
4. Set the lead to Started with its `proposal_id`, and open the proposal. A second click opens the same proposal.

The extracted walls can later give the [wall configurator](WALL_CONFIGURATOR_PLAN.md) a starting point.

---

## Phases

| Phase | Deliverable | Done when |
|---|---|---|
| **0** | Test extraction on 10 to 20 real invites, no UI | Due date and spec section are right on nearly all, and we know how well drawings read |
| **1** | Leads page, add by hand, extraction, sources | A dealer can decide on a real lead without opening its PDFs |
| **2** | Score, lead settings, Start Proposal | The order roughly matches how the dealer would rank the same leads |
| **3** | Forwarded email, merging duplicates | A forwarded invite shows up as a lead with no typing |
| **4** | BuildingConnected sync | Only if dealers have Bid Board Pro and API access |

Phase 0 comes first because the page is only useful if the facts are right.

## Skipped for now

- **A learned score.** Add it once there are enough Started, Passed and Won results to learn from. Store pass reasons from the start.
- **Sending replies** to contractors or portals.
- **Finding new projects.** This covers invites the dealer already receives.
- **Alerts for new leads.** Add them with phase 3, when leads can arrive unseen.

## Open decisions

- **Real samples:** which dealer can share 10 to 20 invites with files, including some they passed on?
- **Bid Board Pro:** do target dealers have it? This decides phase 4.
- **Inbox:** one address shared with the [Coordinator](COORDINATOR_AGENT_PLAN.md), or one just for leads? Default: one inbound setup, separate addresses. That plan says Resend is outbound-only, which looks out of date.
- **Scope:** operable walls only, or other Division 10 products too? Default: operable walls only.
- **File size and retention:** plan sets are large. Set an upload limit, and decide how long passed leads keep their files.
