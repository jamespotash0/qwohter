# Proposal Editor Part 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One page where the dealer chats on the left and always sees the proposal on the right, with files, status, sending and Download PDF on it.

**Architecture:** `BidWorkspace` loses its tabs and is rebuilt from the parts it already has. The pricing chat is told the selected variation, and code refuses a suggestion that changes another one unasked. Wording requests keep going to `proposal-engine`, which already records them in `ai_prompts`, so the thread reads them from there. Download is a small edge function that shares the PDF code with `send-quote`.

**Tech Stack:** React 18, React Query, shadcn/ui, Supabase (Postgres, Deno edge functions), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-proposal-editor-design.md` (part 1). Mockup: https://claude.ai/artifact/Pg2NsFZXiEccSdUiRKYYmZ

## Global Constraints

- Branch `feature/proposal-editor` off `feature/bid-quoting`. Tasks 1 and 2 can start now. Before Task 3, merge the rest of `bid-quoting-work`: it is still changing `send-quote`, `print.ts` and `BidWorkspace.tsx`.
- No cost, profit or margin in the preview, the PDF or the signing page.
- A price changes only on **Apply to quote**.
- The UI says "variation", "Download PDF" and "Send". No "Export" on this page.
- Files under 500 lines, 8pt spacing, 14px body text, colors from the existing CSS variables. No new dependencies.
- Local database only. Browser checks use the Playwright headless shell, never the user's Chrome.
- Baseline on `feature/bid-quoting` at `3d89aec5`: 1,440 tests pass, 577 `tsc -p tsconfig.app.json` errors. Neither may get worse.

**Not in part 1:** copying or renaming a variation, opening an old version, Download PDF on the Proposals list (part 2); pricing files, fixing a line by chat, the dashboard handoff, the sample list (part 3). Until part 2, the version menu stays a read-only list.

## Review Focus

1. A markup covers every variation and the dealer changes it for one: the others keep their price (Task 1).
2. The dealer switches variation while the AI is answering: the answer and any document change stay with the first one (Tasks 2 and 5).
3. "Take 5% off and say so in the intro": the price is suggested first, and the wording runs once, only after Apply (Tasks 2 and 5).
4. Apply works but writing the document fails: the old document is marked out of date, and Download and Send don't use it (Tasks 3 and 4).
5. A wrong quantity is noticed before any price exists: **See lines** is already there to fix it (Task 5).

## Files

| File | Responsibility |
|---|---|
| `supabase/migrations/20261208100000_chat_variation.sql` | Variation on chat messages and wording prompts |
| `supabase/functions/_shared/bid/chat.ts`, `variation.ts` | Chat turn; which variations a change touches |
| `supabase/functions/_shared/signing/make-pdf.ts` | PDF making, shared by send and download |
| `supabase/functions/download-quote/index.ts` | One saved document as a PDF |
| `src/components/features/bids/EditorHeader.tsx`, `PreviewBar.tsx`, `PreviewPanel.tsx` | Header; bar above the preview; the preview |
| `src/components/features/bids/FilesPanel.tsx`, `StatusMenu.tsx`, `LinesDialog.tsx`, `PriceCard.tsx` | One piece of the page each |
| `src/components/features/bids/thread.ts`, `routeMessage.ts` | Pure rules: thread order, where a message goes |
| Deleted | `DocumentPanel`, `DocumentEditBar`, `QuotePanel`, `HistoryPanel`, `StatusBadge`, `ProposalActions` |

---

### Task 1: The chat knows the variation

**Files:** Create the migration and `_shared/bid/variation.ts`. Modify `_shared/bid/chat.ts`, `bid-chat/index.ts`, `src/services/bidsService.ts`, `src/hooks/queries/useBids.ts`, `src/integrations/supabase/types.ts`. Test `src/test/bid/variation.test.ts`, `src/test/bid/chat.test.ts`.

**Interfaces — produces:**
- `proposal_messages.variation_id uuid`, `proposal_messages.then_wording text`, `ai_prompts.variation_id uuid`, all nullable. Both `variation_id` columns have a composite FK to `proposal_variations(id, proposal_id)`, `ON DELETE SET NULL (variation_id)`. `ai_prompts.variation_id` is allowed only on `document` rows.
- `changedVariations(before: Priced, after: Priced): string[]`
- `ChatInput` gains `variationId?: string`; its history rows become `{ role, content, variationId?, totals?: Priced }`.
- `sendChat(bidId: string, text: string, variationId?: string)`

- [ ] Failing tests for `changedVariations`: a 30% job-wide markup replaced by 30% on A and 25% on B returns only `['B']`. Splitting a rule without changing an amount returns `[]`. Compare cost, sell, tax and each line's label and amounts, not `key`, because keys change when a rule is split.
- [ ] Failing tests in `chat.test.ts`, with variations A (selected) and B:
  - the prompt says `"selected":"A"`, and an earlier user message about B starts `[About B's name]`;
  - ops that change B when the reply's `alsoVariations` is `[]` are sent back once, and the corrected reply is accepted;
  - if the second reply still changes B, the turn is `{ kind: 'ask' }` with the message `This would also change Modernfold. Should it change too?`;
  - `alsoVariations: ['B']` lets B change;
  - with no variation selected and at least one existing, any price change becomes an `ask` for which variation to change.
- [ ] Implement. The reply format gains `alsoVariations: string[]`: ids the dealer asked to change besides the selected one. `CHAT_SYSTEM` replaces "Leave variationId null for a step that applies to every variation" with: apply changes to the selected variation only, unless the dealer names others or says all; when a step that covers every variation changes for one, give the others their own copy of the old step.
- [ ] `runChatTurn` stops adding the math to `message`, because the price card shows it (Task 5). An empty message becomes `Here's the new price.` Earlier suggestions that have a `variation_id` get one line in the history with their total and margin, taken from `proposed_totals`. Delete `describeMath` and its tests once nothing calls it.
- [ ] `bid-chat` accepts `variationId`, returns 400 `Unknown variation.` unless it belongs to this proposal and isn't archived, and saves it on the question and the answer.
- [ ] Run the migration twice locally. Extend `supabase/scripts/verify_proposal_quoting.sql`: a message can't point at another proposal's variation. Run `npx vitest run src/test/bid`: all pass.
- [ ] Commit "The pricing chat changes only the selected variation".

### Task 2: Wording through the same chat

**Files:** Modify `_shared/bid/chat.ts`, `bid-chat/index.ts`, `_shared/ask/activity.ts`, `proposal-engine/deps.ts`, `src/services/bidsService.ts`. Create `routeMessage.ts`, `thread.ts`. Test `chat.test.ts`, `src/test/bid/routeMessage.test.ts`, `src/test/bid/thread.test.ts`.

**Interfaces — produces:**
- `ChatTurn` gains `{ kind: 'wording'; usage }`, and `propose` gains `thenWording?: string`.
- `sendChat` returns `{ message: BidMessage } | { wording: true }`.
- `routeMessage(part: Block | null): 'price' | 'document'`
- `BidDetail.wording: WordingEntry[]`, with `WordingEntry = { id; prompt; reply: string | null; failed: boolean; variationId: string | null; changed: boolean; created_at }`
- `buildThread(messages: BidMessage[], wording: WordingEntry[]): ThreadItem[]`

- [ ] Failing tests:
  - `routeMessage` returns `'price'` for no part and for `items` and `pricing` blocks, and `'document'` for `text` and `signature`;
  - a `wording` reply carries no ops;
  - a mixed request gives `propose` with `thenWording` holding only the wording part;
  - `buildThread` orders both kinds by `created_at` and labels each with its variation.
- [ ] Implement. On `wording`, `bid-chat` deletes the question it saved and returns `{ wording: true }`. The browser then sends the dealer's own words to `writeDocument`, which records them in `ai_prompts`, so nothing appears twice in the thread or in AI Activity. `thenWording` is saved as `then_wording` on the suggestion.
- [ ] `logPrompt` takes `variationId` for `document`, and `deps.ts` passes `req.variationId`. `getBid` reads `ai_prompts` for the proposal where `surface = 'document'` (members can already read these).
- [ ] Run `npx vitest run src/test/bid src/test/ask src/test/proposal-engine`: all pass. Commit "One chat for price and wording".

### Task 3: Download PDF

**Files:** Create `_shared/signing/make-pdf.ts`, `download-quote/index.ts`, `src/services/downloadProposalService.ts`. Modify `send-quote/index.ts`, `supabase/config.toml`. Test `src/test/signing/make-pdf.test.ts`, `src/test/components/downloadProposalService.test.ts`.

**Interfaces — produces:**
- `renderPdf(html: string, env: { url?: string; secret?: string }, fetcher?: typeof fetch): Promise<Uint8Array>`, moved from `send-quote` with `Refused` and its messages unchanged.
- `POST download-quote { proposalId, variationId, renderId }` returns `application/pdf`, or `{ error }`.
- `downloadQuote(a: { proposalId; variationId; renderId; fileName }): Promise<void>` and `pdfName(number: string, project: string | null): string`.

- [ ] Failing tests: the existing renderer failures (503 retried once, 413, 422, 504, missing settings) against `renderPdf`; `pdfName('1001.1', 'Conference room / divider')` is `1001.1 Conference room divider.pdf`.
- [ ] Move the code, and see the `send-quote` tests still pass.
- [ ] Implement `download-quote`. It reads the proposal and the render as the caller, so another company gets 404. It requires the render to belong to that proposal and variation, and its printed total to equal that version's stored total, otherwise 409 `The document changed. Try again.` It builds the HTML with `renderSaved` and `printDocument`, using the same arguments as the preview. It writes nothing and works on locked proposals.
- [ ] A signed proposal downloads the signed file through the existing `signedPdfUrl`, not this function.
- [ ] Check locally with the local renderer: the download's text matches the PDF that Send makes for the same render, another company's user gets 404, and the PDF contains no cost or margin figure.
- [ ] Commit "Download a proposal as a PDF".

### Task 4: The page

**Files:** Modify `src/pages/BidWorkspace.tsx`, `QuotePicker.tsx`, `VersionMenu.tsx`, `SendDialog.tsx` (copy only). Create `EditorHeader.tsx`, `PreviewBar.tsx`, `PreviewPanel.tsx`, `StatusMenu.tsx`. Test `src/test/components/BidWorkspace.test.tsx`, `StatusMenu.test.tsx`, `BidWorkspaceSend.test.tsx`.

**Interfaces — produces:** `PreviewPanel` props are `DocumentPanel`'s, plus `part: Block | null`, `onPart(b: Block | null)` and `onBlocks(b: Block[])`. `setBidStatus(bidId, status, wonVariationId?)`.

- [ ] Failing tests:
  - the page has no tabs, and an old `?tab=document` or `?tab=sent` link still opens it;
  - **+ New variation** shows with zero, one and two variations;
  - Download is off with no document, while one is being written, and when it's behind the applied version;
  - after a failed write, the preview says `This document still shows version 2. Version 3 couldn't be written.` with **Retry**;
  - Mark as won asks first, and asks which variation when there are two;
  - a Won proposal offers no status change, upload or message box.
- [ ] Build the layout from the mockup. The header has Back, name, number and customer, `StatusMenu`, **Download PDF** and **Send**. The bar has the variation picker, **+ New variation** and the version menu. Below 1024px, the chat is first and the preview is under it.
- [ ] `PreviewPanel` is `DocumentPanel` without the edit bar, and is always active except behind a dialog. Each missing step has its action: upload a quote, price it in the chat, or open Proposal Style. `OpenedWatch` stays, so sending still requires the new document to have been on screen. **Look It Over** closes the dialog and scrolls to the preview.
- [ ] `StatusMenu` is a popover holding the existing `SentLinks`, then **Mark as won** and **Mark as rejected**. `setBidStatus` writes `won_variation_id` in the same update.
- [ ] `VersionMenu` rows gain the price of the selected variation, the date and who applied it (`applied_by`, or `user_name` when that's empty, from `fetchProposalHistory`).
- [ ] Delete `DocumentPanel`, `HistoryPanel`, `StatusBadge` and `ProposalActions`. Run the component tests: all pass. Commit "Proposal editor: the document is always on screen".

### Task 5: Chat, files and lines

**Files:** Modify `ChatPanel.tsx`, `ReviewCard.tsx`, `AskBox.tsx`, `src/services/bidsService.ts`. Create `FilesPanel.tsx`, `LinesDialog.tsx`, `PriceCard.tsx`. Test `src/test/components/ChatPanel.test.tsx`, `FilesPanel.test.tsx`, `PriceCard.test.tsx`.

**Interfaces — consumes:** `buildThread`, `routeMessage`, `sendChat`, `changedVariations`, `writeDocument`, `PreviewPanel`'s `part` and blocks. **Produces:** `BidDetail.filePaths: Record<string, string>` (attachment id to storage path).

- [ ] Failing tests for the chat:
  - the box says `Working on 1001.2 Modernfold`;
  - with a text part picked, sending calls `writeDocument` with that block and variation, and never `sendChat`;
  - `{ wording: true }` calls `writeDocument` with the original words;
  - switching variation before the answer arrives still writes to the first one;
  - applying a suggestion with `then_wording` calls `writeDocument` once, and **Change** never does;
  - a declined or failed wording request puts the words back in the box;
  - a wording request before any price says `Apply a price first. Then I can change the wording.`
- [ ] Failing tests for the rest: `PriceCard` shows cost, profit, margin and customer price for the selected variation, plus a line for each other variation that changes. **See lines** shows as soon as lines exist, before any price. `FilesPanel` lists a drawing as `Drawing, not used for pricing`, and shows a warning while folded if a file has a problem.
- [ ] Implement. `AskBox` gets a `header` slot for the variation and the "Changing" control. That control is the labelled list from `DocumentEditBar`, so the keyboard can reach every part. Messages saved before Task 1 have no `variation_id` and show as they do now, without a card.
- [ ] `LinesDialog` holds the existing `LinesPanel`, and `ReviewCard`'s "Needs a new manufacturer price" opens it. The "Unapplied changes" notice moves from `QuotePanel` to above the message box.
- [ ] `FilesPanel` opens a file with `getDownloadUrl`. It starts open until a version exists. File chips leave the thread. Delete `QuotePanel` and `DocumentEditBar`.
- [ ] Run `npx vitest run`: all pass. Commit "One chat, a files area and lines on request".

### Task 6: Whole check and docs

- [ ] In the headless browser, on a local proposal with two variations: upload a quote, fix a quantity under See lines, price it, reword a clicked part, change one variation's markup, download, send, and sign as the customer. Check that the preview, the PDF and the signing page show the same total and no cost. Repeat the layout check at 390px, in dark mode and by keyboard.
- [ ] With the real model, at most eight calls on invented data: "30% markup", "make both 25%", "shorter intro", "take 5% off and mention it in the intro", and a change to a rule that covers both variations. Report what each one did.
- [ ] Full `npx vitest run`, the `tsc` count, `npx vite build`, and both verify scripts.
- [ ] Update `BIDS.md`, `EDGE_FUNCTIONS.md`, `LOCAL_DEV.md`, `DATABASE.md`, `DEPLOY_BID_QUOTING.md` (the migration, then `bid-chat`, `proposal-engine`, `send-quote` and `download-quote`, then the frontend) and `OUTSTANDING.md`.
- [ ] Commit "Document the proposal editor".
