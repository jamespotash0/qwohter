# Sprint 3: Send and Sign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A priced bid version becomes a branded proposal document the dealer previews and edits inline, then sends for e-signature as a PDF the engine rendered. Signing marks the bid won. In the UI, bids and proposals are one list called **Proposals**.

**Architecture:** The proposal engine (`supabase/functions/_shared/proposal-engine/`) gains a second view builder that reads a frozen `bid_versions` row instead of `proposals.form_data`, and its document history (`proposal_versions`) hangs off the bid. Sending creates a `proposals` row pointing at the bid and version. A Vercel function renders the engine HTML to PDF with headless Chrome (Supabase edge functions can't run Chrome). The existing signing pipeline (hash, signature markers, tokens, email, stamping) is reused unchanged after the PDF step.

**Tech Stack:** as the foundation plan, plus `puppeteer-core` + `@sparticuz/chromium` in a Vercel serverless function.

**Spec:** [docs/superpowers/specs/2026-12-02-bid-quoting-design.md](../specs/2026-12-02-bid-quoting-design.md) §5.6, §5.7, §10, §12a, §17; engine export rules in [docs/plans/PROPOSAL_ENGINE_PLAN.md](../../plans/PROPOSAL_ENGINE_PLAN.md) "Export".

## Global Constraints

- Every constraint in the foundation plan's Global Constraints still binds (cents, model never types a number, RLS helpers, errors inline, branch rules, 500-line files).
- Work happens in the worktree `/Users/james/Desktop/Coding/AI_apps/WallQu/wall-quote-wizard-bids` (branch `bid-quoting-work`).
- **Numbers on a proposal come only from the bid version's stored `totals` and `snapshot`**, formatted by code (`fmtCents`). The engine's slot contract stays: the model writes wording and slot references, never figures.
- **Send is blocked** while `bidBlockers(...)` returns anything (lines needing review or a new price, unaccepted totals flags), with the blocker messages shown.
- Legacy proposals (no `bid_id`) keep working exactly as today, Google Docs path included. Nothing in this plan deletes the Google path; removal is Sprint 6.
- UI word: **Proposal** everywhere the dealer reads it. Database names (`bids`, `bid_*`) stay.
- Brand: white page, cream (`--accent-cream` / `--card-header-bg`) accent surfaces, coral primary, charcoal text (PRODUCT.md, `src/styles/tokens/light-mode.css`).

## Review Focus

1. **Numbers drift between preview and PDF.** The preview and the sent PDF must render the same template + view; the PDF is rendered on the server from the stored `proposal_versions` row, never from browser HTML. Test in Task 5.
2. **Sending a stale version.** If a newer bid version exists when Send is pressed, the dialog says which version is being sent and offers the latest. Test in Task 6.
3. **Signature marker missing.** A document whose locked closing text lacks the `Signature: ____` marker can't be signed. Send refuses with a clear message instead of producing an unsignable PDF. Test in Task 5.
4. **Duplicate sends.** Double-clicking Send creates one proposal row and one email. Test in Task 5.
5. **Legacy proposal paths regress.** A legacy (Google Docs) proposal still sends and signs. Covered by leaving its branch untouched and a smoke check in Task 5.

---

## Order (James, 2026-12-03)

Run 6a → dashboard-as-chat (done separately) → 6c → 8 → 7 → 1–5 → 6b.
- **6a**: the one Proposals list, with **New proposal** starting the upload → chat flow (no Send yet).
- **6b**: the Send dialog and the Sent panel, after Task 5.

## Task 1: Schema for sent proposals

**Files:** Create `supabase/migrations/20261203000000_bid_proposals.sql`; regenerate `src/integrations/supabase/types.ts`; modify `docs/architecture/DATABASE.md`.

- `proposals`: add `bid_id uuid NULL`, `bid_version_id uuid NULL`, `variation_ids uuid[] NULL`. Composite FK `(bid_id, organization_id) → bids(id, organization_id) ON DELETE SET NULL (bid_id)`; `bid_version_id → bid_versions(id) ON DELETE RESTRICT` (a sent document's numbers must not vanish). Index on `bid_id`.
- `proposal_versions`: add `bid_id uuid NULL` (composite FK as above, cascade), make `proposal_id` nullable, add CHECK `(proposal_id IS NOT NULL OR bid_id IS NOT NULL)`, and a unique index `(bid_id, version) WHERE bid_id IS NOT NULL`. Document history for a bid lives here; wording edits carry across bid versions and recipients (design §14).
- `bids.bid_number`: new bids take the dealer's own proposal numbering so the list reads like their existing proposals. Builder: find how legacy proposal numbers are generated (`generate_next_proposal_number` and `organizations.numbering_config` / `org_prefix`) and use the same scheme for new bids in `createBid`; existing local test bids keep their B-numbers.
- Apply with `supabase migration up` (never `db reset`; the local demo login must survive).
- [ ] Verify in psql inside a rolled-back transaction: inserting a `proposal_versions` row with neither id fails; a `proposals` row pointing at another org's bid fails.
- [ ] Commit "Link sent proposals to bid versions".

## Task 2: Engine view from a bid version

**Files:** Create `supabase/functions/_shared/proposal-engine/bid-view.ts`. Modify `types.ts` (ItemView gains `options: string`, `productType: string`; wall-only fields stay for legacy, filled '' from bids), `prompt.ts` (system text no longer says "operable wall dealer"; it says "a dealer that furnishes and installs manufactured products" and receives the product type packs' names and exclusions as context). Test `src/test/proposal-engine/bid-view.test.ts`.

**Interfaces:**
- `buildBidView(input: { bid: { bid_number: string; name: string; due_date: string | null; site_address: string | null }; client: { name: string; company: string } | null; version: { number: number; snapshot: Snapshot; totals: Priced; created_at: string }; variationIds: string[]; org: OrgRow }): ProposalView`
  - `items`: one per snapshot line in the chosen variations (key = line id, `name` = description, `quantity`, `unit`, `manufacturer`, `model` = part number, `options` joined "; ", `price` = that line's sell from `totals` via `fmtCents`).
  - `pricing.sections`: one per chosen variation (name = variation name, total = its sell); plus `subtotal`, `tax`, `total` from the variation totals. Added lines (labor, freight, fees) appear as sections named by their label.
  - `proposal.number` = bid number + `-v{n}`.
- [ ] TDD: the spec example version (product $40,590 at 30%, labor, freight) produces `pricing.total` "$57,389.00"; two variations produce two sections; no wall-only field is undefined.
- [ ] Commit "Build proposal views from bid versions".

## Task 3: Engine generates for a bid

**Files:** Modify `supabase/functions/_shared/proposal-engine/generate.ts` (accept a `{ bidId, variationIds }` target besides `proposalId`; `latestVersion`/`saveVersion` keyed by bid), `supabase/functions/proposal-engine/index.ts` (load bid + current version + client via the user's client; `proposal_engine_enabled` no longer required for bid targets). Tests in `src/test/proposal-engine/generate.test.ts`.

- Refill / patch / draft decision is unchanged; a new bid version with the same structure refills without a model call.
- [ ] TDD with fake deps: bid target drafts once, then a price-only version change refills with zero model calls; locked overrides survive.
- [ ] `supabase functions serve proposal-engine` boots; commit "Let the engine write proposals for bids".

## Task 4: Proposal preview with inline editing

**Files:** Create `src/components/features/bids/ProposalPreview.tsx`, `src/components/features/bids/EditBar.tsx`; modify `src/pages/BidWorkspace.tsx` (a **Proposal** tab beside Lines; Preview button in the header), `src/services/bidsService.ts` (`generateProposal(bidId, variationIds, instruction?, selectionBlockId?)`).

- Renders the engine's HTML (template + view) in a sandboxed `iframe srcdoc`; selecting text inside a block shows the edit bar ("Change this…") which calls the engine with `selectionBlockId`. Port the interaction from the prototype (`git show feature/proposal-engine:prototypes/proposal-engine/quote.html`), not its styles.
- Loading, error (inline), and "no priced version yet" empty states.
- [ ] `npm run build`; browser check at 1440×900 logged in as the demo user on a bid with a version: preview renders with the version's total; one inline edit round-trips.
- [ ] Commit "Preview and edit the proposal in the bid".

## Task 5: Server-rendered PDF and send

**Files:** Create `api/render-pdf.ts` (Vercel function), `supabase/functions/_shared/proposal-engine/print.ts` (wraps a rendered body in the print stylesheet: Letter, 0.6in margins, repeating table headers, no orphaned headings), `supabase/functions/send-proposal/index.ts`. Modify `supabase/functions/send-for-signature/index.ts` only to accept an already-rendered PDF from storage when `proposal.bid_id` is set (the Google branch stays as is), `supabase/functions/submit-signature/index.ts` (on completion, when `proposal.bid_id` is set: bid → `won`, the signed proposal's version recorded as won, other proposals of the bid → lost). `.env` docs: `PDF_RENDER_URL`, `PDF_RENDER_SECRET` in ENVIRONMENT.md and LOCAL_DEV.md. Tests: `src/test/proposal-engine/print.test.ts`.

- `api/render-pdf.ts`: POST `{ html }` with header `x-render-secret` = `PDF_RENDER_SECRET`; returns `application/pdf`. Uses `@sparticuz/chromium` on Vercel and `CHROME_PATH` locally. 30-second timeout; rejects bodies over 2 MB.
- `send-proposal` (edge): POST `{ bidId, versionId, variationIds, recipient: { name, email }, depositPct, message? }`.
  1. User client: load bid, version, latest `proposal_versions` document for the bid; 404 if not visible.
  2. Recompute `bidBlockers` from documents and lines; 409 with the messages if any.
  3. Render: `render(template, buildBidView(...), locked)` → `print.ts` → POST to `PDF_RENDER_URL`.
  4. Refuse (422 "The closing text has no signature line…") if the rendered HTML lacks the signature marker.
  5. Admin client: insert the `proposals` row (`bid_id`, `bid_version_id`, `variation_ids`, client fields from recipient, `total_value` = chosen variations' sell in dollars for legacy dashboards, `status` 'Submitted'), upload the PDF, then hand off to the existing signing step (token, email, activity). Idempotency key = (bidId, versionId, recipient email, variationIds) within 60 seconds → return the existing row.
- [ ] TDD for `print.ts` (stylesheet present, marker detection helper `hasSignatureMarker(html)`).
- [ ] Local end-to-end: `vercel dev` (or a local Node runner for `api/render-pdf.ts` with `CHROME_PATH`) + functions served; send a priced bid to a test address (local Inbucket); open the signing link; sign; bid shows Won. Legacy proposal send still works (smoke).
- [ ] Commit "Send bid proposals as engine PDFs".

## Task 6: Send dialog and one Proposals list

**Files:** Create `src/components/features/bids/SendDialog.tsx`. Modify `src/pages/Bids.tsx` (title **Proposals**; legacy proposal rows merged into the list with a "Legacy" tag that opens `/proposals/:id/edit`), `src/components/common/layout/AppSidebar.tsx` (one **Proposals** item → the bids list; the old item removed), `src/router/AppRouter.tsx` (`/proposals` → the new list; `/bids/*` routes stay as aliases), `src/pages/BidWorkspace.tsx` (Send button; a **Sent** panel listing this bid's proposals: recipient, version, status, signed date).

- SendDialog: version (defaults to current; if a newer one exists, says so), variations (checkboxes; Sprint 4 adds combined/separate), recipient name and email (prefilled from the bid's client), deposit %, message. Shows blockers instead of the Send button when any exist.
- Copy says Proposal, never Bid, in the UI.
- [ ] Browser check: sidebar has one Proposals item; the list shows new and legacy rows; Send is disabled with blocker text on a bid needing review; a sent proposal appears in the Sent panel.
- [ ] Commit "One Proposals list, and send from the proposal".

## Task 7: Quoting settings: a setup assistant (James, 2026-12-03: "just have it be an AI agent")

**Files:** Create `supabase/functions/_shared/proposal-setup/tools.ts` (tool definitions), `supabase/functions/_shared/proposal-setup/prompt.ts` (system prompt carrying the prototype's rule-drafting, interview and locked-text extraction guidance, ported from `git show feature/proposal-engine:prototypes/proposal-engine/setup.mjs`), `supabase/functions/proposal-setup/index.ts` (edge function reusing `_shared/ask/run.ts`'s loop with these tools), `src/components/features/settings/QuotingTab.tsx`. Reuse the dashboard's thread and confirm-card components (Task 16) rather than duplicating them. Modify `src/components/features/settings/settingsTabs.tsx` (Quoting group: Proposal style). Tests in `src/test/proposal-setup/`.

- The tab is one chat. The dealer drops 1–5 past proposals (stored in `proposal_kit_samples` / its bucket; PDFs passed to the model as documents) or just types instructions.
- Read tools: `read_kit()` (current rules, locked blocks, terms), `list_samples()`. Action tools (confirm-gated cards, never auto-saved): `save_rules(rules_md, summary)`, `save_locked_block(name, html, summary)` (must contain the `Signature: ____` marker for the acceptance block), `set_terms(depositPct?, validityDays?, paymentTerms?, summary)`, `remove_sample(id, summary)`.
- Behaviour: after samples arrive it drafts rules, then asks at most one question at a time about cases the samples don't settle (one wall vs many, mixed STC, alternates as add-ons, missing data), then shows the closing text it found verbatim as `save_locked_block` cards. Later messages edit the kit the same way ("deposit is 40% now").
- Admin/Owner only (proposal_kits RLS); members see the saved style read-only.
- [ ] TDD: tool definitions (every action requires summary); a fake-model run where samples lead to a `save_rules` proposal and nothing is written before confirm.
- [ ] Browser check on :8092 as the demo user: drop a sample PDF, get a drafted-rules card, confirm it, reload and see it saved.
- [ ] Commit "Set up proposal style by talking to an assistant".

## Task 6c: Variations as numbered rows, and the 6a review fixes

- Bid rows group like legacy versions: the parent row is the proposal (number, name, client, price range, overall status); each variation is a sub-row numbered `{number}.{n}` in variation sort order ("1001.1 Fabric"), with its own sell total from the current version and status. Group key `bid:${id}` so a bid never merges with a legacy group.
- 6a review fixes: bid rows (parent and variation sub-rows) are not selectable (`enableRowSelection`), so no bulk legacy mutation can receive a bid id; numbering can't collide (legacy allocator and createBid share one counter; orgs with no Proposal config get the same prefix both ways); tests for the row mapping, grouping and selection guard.
- Commit "Show proposal variations as numbered rows".

## Task 8: Create proposal opens a chat workspace (design §18)

**Files:** `src/pages/BidWorkspace.tsx` (new layout: chat left ~55%, right sidebar tabs Files · Lines · Proposal; Proposal tab shows "Preview arrives with Sprint 3 Task 4" until then), `src/components/features/bids/ChatPanel.tsx` (becomes the main chat: attach/drop/paste → `uploadBidFiles` on this bid → posts the ingest result into the thread as a system message the model sees; Claude-style thread reusing the dashboard's chat components), `supabase/functions/bid-chat/index.ts` + `_shared/bid/chat.ts` (new reply kind `update` with confirm-gated fields: proposal name, client contact/company (by search), project/site address, due date; "start a variation" asks for its quote and the next upload goes to a new variation), `src/components/features/proposals/table/ProposalsTableToolbar.tsx` + `src/pages/Proposals.tsx` (Create proposal → `createBid` with a placeholder name → navigate to the workspace; no drop dialog).
- The first assistant message in a new proposal: "Drop the manufacturer quote and tell me how you'd like it priced — or tell me about the job first."
- Every change still needs a click (Apply / Confirm). Ingest results are facts from code (line count, totals check, flags), not model text.
- Browser check on :8092: Create proposal → empty workspace with chat → attach a .sif → thread shows what was read and Lines tab fills → "30% on product, 5 installers 3 days at $200" → ask → answer → Apply → Lines tab shows sell; screenshot.
- Commit "Create proposal opens a chat workspace".
