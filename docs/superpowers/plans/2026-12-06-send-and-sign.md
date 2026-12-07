# Send and Sign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A priced proposal becomes a branded document the dealer previews and edits, sends to a customer for e-signature as a PDF, and wins when the customer signs.

**Architecture:** One `proposals` row per job (`flow = 'quote'`). A **send** is a `proposal_signing_tokens` row pinned to one priced version (`proposal_versions`), one variation, and one document (`proposal_renders`). The proposal engine gets a second view builder that reads a frozen version. A Vercel function turns the engine's HTML into a PDF with headless Chrome, because Supabase functions can't run Chrome. The existing PDF marker scan, hash check, signing page and signature stamping are reused. Status changes happen in two database functions, so a send or a signature is all-or-nothing.

**Tech Stack:** React 18 + TS + Vite, Supabase (Postgres, Deno edge functions), Anthropic SDK (already used by the engine), `puppeteer-core` + `@sparticuz/chromium` in one Vercel function.

**Spec:** [2026-12-02-bid-quoting-design.md](../specs/2026-12-02-bid-quoting-design.md) §5.6, §5.7, §9 note, §12a, §14, §21; engine export rules in [PROPOSAL_ENGINE_PLAN.md](../../plans/PROPOSAL_ENGINE_PLAN.md) "Export". The spec's sprint 3 scope is **one variation to one recipient per send**; the combined document is sprint 4. The spec predates the fold-in: read "a `proposals` row per sent document" as "a signing token per sent document".

## Global Constraints

- Worktree `/Users/james/Desktop/Coding/AI_apps/WallQu/wall-quote-wizard-bids`, branch `bid-quoting-work`. Two other sessions commit here: commit by explicit path only; never stash, reset, clean or push.
- Never touch the linked Supabase project (it is production): no `--linked`, `db push`, `migration repair`, `functions deploy`, `secrets`. Migrations up to and including `20261206200000` are live there and frozen; `20261206300000_ai_activity.sql` belongs to another session.
- New migrations are additive, idempotent, and applied locally with `supabase migration up --local`, never `db reset`.
- Money is integer cents; every figure on a document comes from the version's stored `totals`/`snapshot` through `fmtCents`. The model writes wording and slot references, never numbers. The server never trusts totals from the browser.
- Cost, profit, margin and manufacturer net prices never reach a document view, a prompt, the PDF or the signing page.
- Legacy proposals (`flow = 'legacy'`, Google Docs) keep sending and signing exactly as today.
- No test may send a real email. `.env.functions` holds a live `RESEND_API_KEY`; local sends run with it unset.
- UI copy says **Proposal** and **Customer**. Files stay under 500 lines. Errors show inline. Docs change with the code.

## Review Focus

1. **The customer opens an old link.** After a resend, the earlier version's link says it was replaced and cannot be signed. (Tasks 1, 5)
2. **Two customers sign at once, or sign after the proposal is Rejected.** One signature wins; the other sees a clear message and no signature row or signed PDF is kept. (Tasks 1, 5)
3. **The dealer double-clicks Send, or the email fails.** One link, one email; a failed email still shows the link to copy, and the dealer can retry. (Tasks 1, 5, 7)
4. **The price changed after the preview.** The sent PDF is rendered from the same version the dialog names; a stale version is refused. (Task 5)
5. **Closing text with no signature line, or one for each side.** The customer always gets exactly one place to sign, and it is never the dealer's line. (Tasks 4, 5)

---

### Task 1: Sends and signatures in the database

**Files:** Create `supabase/migrations/20261206400000_send_quote_proposals.sql`, `supabase/scripts/verify_send_and_sign.sql`. Modify `src/integrations/supabase/types.ts` (by hand, affected tables only), `docs/architecture/DATABASE.md`, `docs/guides/DEPLOY_BID_QUOTING.md` (push 3).

**Interfaces (produces):**
- `proposal_renders` + `variation_id uuid`, `proposal_version_id uuid` (both nullable; legacy renders have neither).
- `proposal_signing_tokens` + `proposal_version_id uuid`, `variation_id uuid`, `render_id uuid`, `total_cents bigint` (all nullable; null on legacy rows), CHECK that all four are set or none is.
- All three references are same-proposal composite foreign keys: `proposal_variations`, `proposal_versions` and `proposal_renders` each get a guarded `UNIQUE (id, proposal_id)` if missing. Deleting a whole proposal must still cascade.
- `record_quote_send(p jsonb) RETURNS TABLE(token_id uuid, access_token uuid, is_new boolean)`, service role only. `p`: `proposal_id, variation_id, version_id, render_id, total_cents, client_email, client_name, client_company, pdf_path, pdf_hash, signature_positions, expires_at, sent_by`. Locks the proposal row, then:
  1. raises `not a quote proposal` unless `flow = 'quote'`; `This proposal is locked (won/rejected).` unless status is Draft or Submitted; `stale version` unless `version_id = current_version_id`;
  2. if a Pending/Viewed, unexpired token exists for the same **render**, variation and lower(email), returns it with `is_new = false` and changes nothing;
  3. sets to `Revoked` every other Pending/Viewed token on this proposal that is on a different version, or is for the same variation and lower(email) (a reworded or expired copy);
  4. inserts the token and sets status `Submitted` (and `submitted_at` if null).
- `accept_quote_signature(p jsonb) RETURNS text`, service role only. `p`: `token_id, signer_name, signer_email, signer_company, signature_type, signature_data, signature_font, signed_pdf_path, ip_address, user_agent`. Locks proposal then token; returns `'already_signed' | 'revoked' | 'expired' | 'closed'` without writing a signature, or `'ok'` after: inserting `proposal_signatures`, token `Signed`, proposal `Won` with `won_variation_id`, `won_at` and `current_version_id = ` the signed version, and every other open token on the proposal `Revoked`. `closed` means status is not `Submitted`.
- A trigger so members can't change a quote token's `proposal_version_id, variation_id, render_id, total_cents, unsigned_pdf_path, unsigned_pdf_hash, access_token` or set it to `Signed`; the two functions and the service role can. Members also can't insert a token on a quote proposal directly. Legacy tokens are unaffected.

- [ ] Write `verify_send_and_sign.sql` first (runs in a transaction, rolls back, raises on failure). Cases: a send moves Draft to Submitted; the same send twice returns the same token with `is_new = false`; a newer version's send revokes the older link but not another variation or another customer on the same version; a reworded document to the same customer replaces that customer's link; stale version refused; Rejected refused; sign moves to Won with the right variation and version and revokes the rest; second sign on another link returns `revoked`; expired returns `expired`; sign after a member set Rejected returns `closed` and leaves no signature; a member cannot insert a quote token, swap its PDF, or mark it Signed, and cannot call either function; a legacy token still inserts and updates as a member; a token cannot reference another proposal's version, variation or render; deleting the proposal removes everything.
- [ ] Run it, see it fail, write the migration, `supabase migration up --local`, see it pass. Re-run the migration file inside `BEGIN … ROLLBACK`: no errors.
- [ ] Report what `handle_proposal_status_change`, `sync_project_on_proposal_status_change` and `normalize_proposal_status` do on these transitions.
- [ ] Commit "Record sends and signatures for quote proposals".

### Task 2: A document view from a priced version

**Files:** Create `supabase/functions/_shared/proposal-engine/quote-view.ts`, `src/test/proposal-engine/quote-view.test.ts`. Modify `types.ts`, `prompt.ts`, `src/test/proposal-engine/prompt.test.ts`.

**Interfaces (produces):**
- `KitTerms = { depositPct?: number; validityDays?: number; paymentTerms?: string }` (the shape saved in `proposal_kits.terms`; confirm against `_shared/proposal-setup`).
- `buildQuoteView(input: { proposal: { proposal_number: string; project_name: string | null; job_location: string | null; due_date: string | null }; client: { name: string; company: string }; version: { number: number; snapshot: Snapshot; totals: Priced }; variationId: string; terms: KitTerms; today: string; org: OrgRow }): ProposalView`
- `ItemView` gains `options: string` and `tag: string` ('' for legacy). `ProposalView` gains `terms: { depositPct: string; depositAmount: string; balanceAmount: string; validityDays: string; paymentTerms: string }` ('' values for legacy).

Rules:
- Items are the variation's `product` snapshot lines, in snapshot order; price is that line's sell.
- Sections, in order: the product, named by the variation; then freight; then what the dealer added (labor, fixed lines, charges, discounts). The product section also absorbs every other line from the manufacturer's quote (their tax, fees, discounts, labor): those are pass-through costs, and printing them by their own label gives away the dealer's net. When it absorbs anything, item prices are '' so no list of rows fails to add up. With no product lines there is no product section.
- Labels: freight is "Freight". A discount is "Discount" unless the dealer typed a label on the op. Labor is the dealer's label, or "Installation" when there is none or it shows how it was priced (a $ amount, a rate, or crew × days). Labels are customer-facing, and the pricing chat's prompt says so.
- Section keys come from kind and label, never from the op's position, so reordering steps can't move an amount under another heading. `pricing.tax` is '' when there is no tax. `total` = variation `sellCents`, which already includes tax; `tax` = `taxCents`; `subtotal` = the difference. A send's `total_cents` is `sellCents`.
- `proposal.number` is the proposal number, plus `.{n}` when the snapshot has more than one variation (n = 1-based position by `sort`), matching the Proposals list. `validUntil` = `today` + `validityDays`, '' if unset. `depositAmount` = deposit percent of total, rounded half away from zero in cents; `balanceAmount` = total minus deposit.
- `info` carries `projectName`, `jobLocation`, `clientName`, `clientCompany` under the names the legacy view already uses (read `infoView` and the fixture).
- The prompt describes "a dealer that furnishes and installs manufactured products" instead of an operable wall dealer, and explains the new fields. Wall-only fields are '' and the prompt tells the model to leave out empty ones.

- [ ] Tests first: product $40,590.00 cost at 30% with labor and freight gives the section and total strings the pricing engine computes for the same snapshot (build expectations with `price()`, then assert one literal total so a formatting bug can't hide); sections sum to subtotal; two variations number `.1`/`.2`; deposit plus balance equals total on an odd cent; **no cost, profit, margin, net or manufacturer list figure appears anywhere in `JSON.stringify(view)`**; no field is undefined.
- [ ] Implement, all `src/test/proposal-engine` green, commit "Build document views from priced versions".

### Task 3: The engine writes documents for quote proposals

**Files:** Modify `_shared/proposal-engine/{generate,types}.ts`, `supabase/functions/proposal-engine/index.ts`, `src/test/proposal-engine/generate.test.ts`, `docs/guides/EDGE_FUNCTIONS.md`. Split `index.ts`'s IO into `supabase/functions/proposal-engine/deps.ts` if it passes 300 lines.

**Interfaces:**
- Request gains `variationId?: string`; required when the proposal's `flow` is `quote` (400 otherwise).
- `loadProposal` returns `{ orgId, view }` so `generate()` no longer knows which flow it is; the legacy path builds its view exactly as before.
- `latestVersion(proposalId, variationId?)` returns the latest render for that variation, or, when it has none, the proposal's latest render of any variation so wording edits carry over. It also returns `nextVersion`, because `version` is unique per proposal, not per variation. Reusing another variation's render always goes through a patch, never a refill.
- `saveVersion` stores `variation_id` and `proposal_version_id`; the result gains `renderId: string` in every 200 case.
- Quote proposals pass `quote: true` to `buildDraftMessages` and `buildPatchMessages`; legacy ones don't.
- The company logo: `org.logo_data` is `{ logo_url: <path in the private organization-logos bucket> }`. The edge function loads it and the view's `company.logo` is a `data:` URL, or '' when there is none or it isn't a PNG, JPEG, WebP or SVG under 1 MB; a template never shows a broken image. Saved view snapshots store a short reference instead of the image bytes, and rendering (preview and send) puts the image back.
- `needsModel` also says yes when tax appears or disappears.
- Locked text that uses a term the kit hasn't set is refused: 409 `Your closing text mentions a deposit, but none is set. Add it in Knowledge → Proposal Style.` (same wording pattern for the validity period and payment terms). Legacy proposals keep refusing `{{terms.*}}` as before.
- The request carries `today` (`YYYY-MM-DD`, the dealer's local date); refused unless it is within a day of the server's date.
- "Nothing changed" returns the existing render only if its `proposal_version_id` is the current one; otherwise it saves a refill pinned to the current version. No model call in either case.
- Every instruction is logged with the helpers in `_shared/ask/activity.ts`: `logPrompt(admin, { org, userId, surface: 'document', proposalId, prompt })` before the model call (user id from `getUser()`), then `logDocument(admin, promptId, renderId | null, note?)` (null = no change or declined), or `logFailed(admin, promptId)` on an error. Drafts and refills without an instruction log nothing. The helpers never throw, so a failed log never loses the document.
- Errors: 409 `Price this proposal first.` with no current version; 409 with `LOCKED` from `_shared/bid/lock.ts` when locked; `proposal_engine_enabled` is checked only for legacy proposals.

- [ ] Tests first with fake deps: first call drafts once; a price-only new version refills with zero model calls and a new `renderId`; a second variation patches from the first; locked overrides survive; unpriced and locked make no model call; the existing legacy tests pass unchanged apart from the deps shape.
- [ ] Implement, commit "Let the engine write quote proposals".

### Task 3b: Code writes every row

Review of Task 3 showed that a model placing one slot per item and per price can leave rows out, mislabel them, or run out of room on a long quote. For quote proposals the model now writes the look of **one** row, and code repeats it. Legacy templates keep today's language.

**Files:** Create `_shared/proposal-engine/repeat.ts` and `src/test/proposal-engine/repeat.test.ts`. Modify `slots.ts`, `validate.ts`, `leftovers.ts`, `generate.ts`, `patch.ts`, `prompt.ts`, `quote-view.ts` (adds `pricing.rows`), `types.ts`, and their tests.

**Template language, quote proposals only:**
- `data-each="items"` on one element: it is repeated for every item in order, with `{{item.<field>}}` inside.
- `data-each="pricing"` on one element: it is repeated for `view.pricing.rows`, with `{{row.label}}` and `{{row.amount}}`. Code builds the rows and their labels: every section, then Subtotal and Tax when there is tax, then Total. Each repeated element gets `data-kind="section|subtotal|tax|total"` so CSS can style it.
- `data-if="<path>"` on any element: the element is left out when that value is ''. Every slot that can be '' must be inside an element with a matching `data-if`.
- Repeats don't nest. `{{items.<id>…}}` and every `{{pricing.…}}` slot are refused; amounts come only from the two repeats and `{{terms.summary}}`.
- A template must contain exactly one of each repeat, with `item.name`, `row.label` and `row.amount` in them. CSS may not hide any of it (`display: none`, `visibility`, zero size or opacity, text the colour of its background, off-page positions).

- **Code also writes every word that names an amount.** Headings of the item table come from `{{label.item}}`, `{{label.quantity}}` and `{{label.price}}` ("Price", never "Unit price": it is the line's total); typed headings there are refused, and only `item.*` slots are allowed inside the item row. Money appears in prose only through `{{terms.summary}}`, one or two sentences written by code from the deposit, balance, payment terms and validity; `{{pricing.total}}` and the deposit and balance amounts are no longer placed by the model. Filters are not available on quote slots.
- **Prose doesn't talk about charges or inclusions:** tax, freight, shipping, delivery, discount, free, no charge, included, excluded, by others, and typed time units are refused outside locked text ("furnish and install" is fine).
- **Banners:** `data-band="#rrggbb"` on a top-level element. Code checks that white text on it reaches 4.5:1 and writes the colours itself, with `!important`, for the band and everything in it. No repeats, locked text or nested bands inside; a logo sits on white.
- The column check runs on the real render. Empty values never leave a blank line, and a numeric heading aligns like its column.

**What follows from that:**
- Adding, removing, reordering or repricing anything is a refill with no model call. The model runs for a first draft, a user's instruction, a kit change the template can't satisfy, or leftovers in prose.
- Reply size doesn't depend on the number of lines. A 200-line quote drafts like a 5-line one.
- The model is shown a sample of at most 12 items and the count, never all of them.

**Numbers in prose (quote only):** refuse every `\p{N}` character, entity or CSS form of one, and number words from two up, hundred, thousand, half, quarter, dozen, percent and dollars. "One" is allowed except before a unit of money, time or quantity. Durations, warranties and percentages belong in closing text or terms.

**Leftovers:** a manufacturer matches on any distinctive word of its name ("Hufcor" from "Hufcor, Inc."), ignoring words such as Company, Door, Systems and Products. Section names no longer on the proposal are checked too, including ordinary ones like Installation.

**Closing text:** an edit must keep every number and slot in the same order and can't be empty. A request to change a number gets a note: `Numbers in your closing text are set in Knowledge → Proposal Style.` `lockedChanges` gains `before` and `after` as plain text, so the dealer sees the wording, not the model's description of it. A variation's own closing edit is checked for leftovers again when its products change.

**Also:** archived variations are refused (404). A failure says what happened: too long, declined, or failed checks, and whether an earlier document still stands. A whole request must finish within 140 seconds, or stop with a clear message before the platform cuts it off. `deps.ts` gets tests for access filters, the logo path and the conflict mapping.

- [ ] Every scenario in the Task 3 review becomes a failing test first, with the review's own scripted replies.
- [ ] Live, at most four model calls, local and invented data: a 120-line draft (time, cost, and every line present), tax added (no call), a second variation, and one instruction.
- [ ] Commit "Code writes every item and price row".

### Task 4: Documents as PDFs

**Files:** Create `api/render-pdf.ts`, `supabase/functions/_shared/proposal-engine/print.ts`, `src/test/proposal-engine/print.test.ts`, `scripts/render-pdf-local.mjs` (serves the same handler on :8787 with `CHROME_PATH`). Modify `package.json`, `vercel.json` (memory/duration for this function only), `docs/reference/ENVIRONMENT.md`, `docs/guides/LOCAL_DEV.md`.

**Interfaces (produces):**
- `printDocument(body: string, title: string): string`: a complete HTML document with the print stylesheet (US Letter, 0.6in margins, repeating table headers, rows and the signature block never split, headings kept with what follows, page numbers).
- **Code writes the customer's signature block; it never guesses whose line is whose.** `printDocument(body, title, { acceptedFor, sellerNames })`:
  - The closing text has exactly one signature line and its own label doesn't name the seller (customer words such as "Accepted by" are fine): that line becomes the customer's, normalized in place (`Signature: ____ Date: ____`, one line of its own, no inherited text styles).
  - Anything else (none, several, or one labelled Dealer, Contractor, Seller, Company or the dealer's name): the closing text prints as written, and code adds its own block after it: "Accepted for {customer}", signature, date, printed name.
  - Every other blank in the document is drawn as a rule instead of underscores, so it looks the same but can never be picked up as the place to sign.
  - The block code writes stays on one page with the line before it. Long terms above it may break normally.
- So a document can always be signed, and nothing is refused for a missing line. `hasSignatureMarker` is true for every output of `printDocument`; the scan of the finished PDF finds exactly one place to sign, and it is the customer's.
- Nothing is ever clipped: long words wrap, over-wide tables are scaled to fit, and one that would fall below a readable size gets a 422 naming the problem.
- `POST /api/render-pdf` body `{ html: string }`, header `x-render-secret`. 401 on a missing, unset or wrong secret (constant-time compare), 413 over 2 MB, 504 after 30 s, else `application/pdf`.
- The page renders with JavaScript off and every network request blocked except `data:` URLs, because the HTML includes text a model wrote and the function runs on our infrastructure.

- [ ] Tests first for `print.ts` (marker found across attribute-heavy markup, not found when split between elements or too short; title escaped) and for the handler's 401/413 paths.
- [ ] Render a three-page sample locally; confirm page size, repeated headers, no split signature block, an `<img src="http://…">` and a `<script>` do nothing, and that the existing marker scan finds the signature in the output.
- [ ] Commit "Render proposal documents to PDF".

### Task 5: Send and sign

**Files:** Create `supabase/functions/send-quote/index.ts`, `supabase/functions/_shared/signing/pdf.ts` (moved from `send-for-signature`: `computePdfHash`, `scanPdfForSignatureMarkers`, `prepareUnsignedPdf`), `supabase/functions/_shared/signing/email.ts` (moved: `sendSigningEmail`), `supabase/functions/_shared/signing/status.ts`, `src/test/signing/status.test.ts`. Modify `send-for-signature`, `submit-signature`, `get-signing-data`, `track-signing-view`, `signature-reminders`, `supabase/config.toml`, `docs/guides/EDGE_FUNCTIONS.md`, `docs/features/PROPOSALS.md`.

**Interfaces (produces):** `POST send-quote` `{ proposalId, variationId, versionId, renderId, client: { name, email, company? }, message?, expiresInDays? }` → 200 `{ tokenId, signingUrl, emailSent, emailError, resent }`.

Order inside `send-quote`:
1. The caller's own client loads the proposal (404 if RLS hides it); 409 `LOCKED` unless Draft/Submitted; 409 if `versionId` isn't current or the variation isn't in its snapshot.
2. Recompute blockers on the server with `bidBlockers` and compare live lines with the version (`diffVersions`); 409 `{ error, issues }` if anything is open.
3. Load render `renderId`; 409 `The document changed. Look it over again before sending.` unless it is the newest one for this version and variation. What the dealer looked at is what goes out.
4. Rebuild HTML from the stored template and view, and pass the customer's company (or name) as `acceptedFor`.
5. `prepareUnsignedPdf` erases only the normalized marker, never the text or borders around it, for quote sends; legacy sends keep today's behaviour. `printDocument` → `PDF_RENDER_URL` with `PDF_RENDER_SECRET` → scan → prepare → hash → upload to the private `proposal-documents` bucket. 422 if the scan can't find the marker in the finished PDF. Store the path, never a public URL.
6. `record_quote_send`. If it raises or returns `is_new = false`, delete the PDF just uploaded.
7. Email the link (also when `is_new = false`: that is a retry), log `Sent` activity. An email failure is reported, not thrown.
- The link's origin is `APP_URL`; a localhost origin from the request is accepted only when `APP_URL` is itself localhost. `message` is escaped. Email is validated. One caller can send at most 20 an hour per organization (count recent tokens).

Signing side:
- `status.ts`: `signingBlock(token, now): null | { code, message }`, case-insensitive, used by every public signing function. Today `get-signing-data` compares with lowercase words while the column stores `Signed`/`Revoked`/`Expired`, so revoked and signed links still open; fix it for legacy links too, and write `Expired` with the stored casing.
- `submit-signature`: for a quote token, stamp and upload the signed PDF first, then `accept_quote_signature`; on anything but `ok`, delete the signed PDF and return that message with 409. The legacy branch keeps its current writes. Drive copy, emails and notifications follow in both branches.
- The signed PDF is attached to the customer's and the dealer's emails, in both flows (James, 2026-12-07): the download link expires after 7 days. Over 10 MB, the link goes alone.
- `signature-reminders` skips tokens `signingBlock` refuses and proposals no longer `Submitted` (quote flow).

- [ ] Tests first for `status.ts`.
- [ ] Local end to end with `RESEND_API_KEY` unset and the local renderer: send, double send, resend on a newer version (old link refused), sign (Won, right variation and version), second link refused, Rejected refused, tampered PDF refused, another org's user gets 404. Then legacy: its functions still boot and an existing-shape legacy token opens and signs.
- [ ] Commit "Send quote proposals for signature" and "Signed, revoked and expired links stop opening".

### Task 6: Preview and edit the document

**Files:** Create `src/components/features/bids/DocumentPanel.tsx`, `src/components/features/bids/DocumentEditBar.tsx`, `src/services/proposalDocumentService.ts`, `src/hooks/queries/useProposalDocument.ts`. Modify `src/pages/BidWorkspace.tsx` (a **Document** tab between Quote and History), `docs/features/BIDS.md`.

- Opening the tab shows the saved document for the picked variation; if there is none for the current version, it generates one, with progress text because a first draft takes up to a minute.
- The HTML renders in an `iframe` with `sandbox="allow-same-origin"` and no scripts, at Letter width, scaled to fit.
- Clicking a block selects it and opens the edit bar ("Change this…"); Enter sends the instruction with `selectionBlockId`. The reply's `note` and any `lockedChanges` show above the document. One request at a time; a failed edit keeps the old document and shows why.
- States: not priced, no proposal style saved (link to Knowledge → Proposal Style), generating, error with Retry, unapplied changes (says which version the document shows), locked (read-only).

- [ ] Component tests for the state choice; browser check on :8092 with a priced local proposal: total matches the Quote tab, one edit round-trips, long documents scroll, phone width works.
- [ ] Commit "Preview and edit the proposal document".

### Task 7: Send dialog and sent links

**Files:** Create `src/components/features/bids/SendDialog.tsx`, `src/components/features/bids/SentLinks.tsx`, `src/services/sendQuoteService.ts`, `src/hooks/queries/useSentLinks.ts`. Modify `src/pages/BidWorkspace.tsx`, `src/components/features/bids/ProposalActions.tsx`, `src/lib/realtimeSubscriptions.ts` (only if signing tokens can join the existing subscription), `docs/features/BIDS.md`.

- **Send for Submission** opens the dialog after the checks already in `checkAndSend`; the separate "Send This Proposal?" confirm goes away, since the dialog is the confirm.
- Fields: variation (only when there is more than one; shows number and total), customer name, email, company (prefilled from the proposal's contact), message, link expiry (default: the kit's validity days, else 30). It names the version, total and deposit being sent. Primary button: "Send to jane@hartwell.com".
- Opening the dialog asks the engine for the document (no AI call unless it has never been written or its structure changed), so its date is today's and its `renderId` is the one sent. "Look it over" opens it in the Document tab.
- After sending: the link with Copy, and whether the email went out. Email failed: say so plainly, keep the link, offer Try Again.
- Submitted proposals show **Sent**: each link's customer, variation, version, total, status (Sent / Viewed / Signed / Replaced / Expired), dates, Copy link, Cancel link (sets `Revoked`), and Send again. Signed ones open the signed PDF through a short-lived signed URL.

- [ ] Component tests: button disabled while sending; server issues list shown; email failure keeps the link. Browser check of the whole path on :8092, including the customer signing page and the proposal turning Won.
- [ ] Commit "Send a proposal from its workspace".

### Task 8: Whole-feature check

- [ ] Full vitest, `tsc` no worse than 531, `npm run build`, both verify scripts, and push-3 migrations in order on a copy of production's schema, twice.
- [ ] Deploy guide: `PDF_RENDER_URL`, `PDF_RENDER_SECRET`, `ANTHROPIC_API_KEY`, function list, and order.
- [ ] Final review on the most capable model over the whole range.
