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

> Tasks 1-5 and 6b were replaced on 2026-12-06 by [2026-12-06-send-and-sign.md](2026-12-06-send-and-sign.md), after bids were folded into `proposals`. The tasks below are done.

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
