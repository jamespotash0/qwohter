# Bid Quoting: Design

**Status:** draft for James's approval, 2026-12-02.
**Builds on:** [dealer-quoting-spec.md](../../plans/dealer-quoting-spec.md) (the product spec; this doc decides how it lands in this codebase). Branch `feature/bid-quoting` (develop + proposal engine).

---

## 1. Why

A dealer gets a manufacturer quote (their cost) and has to turn it into a priced, branded proposal, then redo it on every revision. Today that's retyping into Excel and Word. James wants the step after manufacturer quoting to be **as fast as possible and free of mistakes**.

"Free of mistakes" comes from structure, not from the AI:
- the AI reads files and interprets instructions;
- code does every calculation, in integer cents;
- every extracted quote is checked against its own stated totals before it can be used;
- one live set of numbers per job, so copies can't disagree.

The old wizard (dealer types in walls, picks options) is replaced by **upload files, then talk to the AI**.

## 2. Goals, non-goals, anti-goals

**Goals**
1. Start a quote by dropping any files: PDF, XLSX/CSV, DOCX, SIF, images, ZIP.
2. Manufacturer quote → line items, checked against the document's stated totals.
3. Price by chat: "30% on product, 5 installers × 3 days at $200, labor up 20%". The AI turns that into typed pricing steps; code applies them and shows the math.
4. Every applied change is a frozen version with a readable diff.
5. **Variations** (fabric vs glass, each from its own manufacturer quote) sent either as one combined proposal or as separate proposals, chosen at send time. This is the common case.
6. **Add-ons and deducts** ("add a pass door") are handled by the dealer before sending: they tell the AI, it becomes a new version. No alternates structure (James, 2026-12-02: option C).
7. **Recipients** (same bid to several GCs) supported in the data, simple in the UI.
8. Works for any product type. Product-type knowledge (labor methods, exclusions, CSI sections, extraction hints) lives in data ("product type packs"), not code.
9. A test bench that runs James's sample quotes through ingestion and scores the result.

**Non-goals**
- Configuring products, estimating manufacturer cost, or any product library. The wall configurator, staff review and spec-extraction prototype work is parked and won't return.
- Chrome extension, inbound email, SMS edits (spec phase 2/3).
- Migrating legacy proposals into bids.

**Anti-goals** (failure even if it "works")
- A number on a proposal that code didn't calculate.
- A quote extraction whose lines don't add up to the document's totals and isn't flagged.
- A price that lands without the dealer clicking Apply.
- Sending while a line is `needs_reprice`.
- Two places holding the "current" price of the same job.

## 3. Vocabulary

| Term | Meaning | Lives in |
|---|---|---|
| **Bid** | The job being quoted, from first upload to won/lost | `bids` |
| **Variation** | A whole separately priced version of the job, from its own manufacturer quote (Fabric vs Glass) | `bid_variations` |
| **Line** | One line item, from a source document | `bid_lines` |
| **Product option** | A choice on a line (fabric color, glazing). Text on the line. | `bid_lines.options` |
| **Pricing step** | A typed operation (markup, labor, freight…) that code applies | `bid_versions.ops` |
| **Version** | Frozen snapshot of lines + steps + totals, bid-wide | `bid_versions` |
| **Recipient** | Who a proposal goes to | `bid_recipients` |
| **Proposal** | The rendered document sent to one recipient from one version (existing table) | `proposals` |

UI uses dealer words; confirm "variation" with dealers before launch (open question).

## 4. Approaches considered

| | A. Proposal row stays the hub | **B. Bid layer above proposals (chosen)** | C. All in `proposals.form_data` |
|---|---|---|---|
| Shape | Lines + steps hang off a proposal; revisions copy the row | Bid → variations → lines; frozen versions; proposals rendered from a version | Extend the JSONB |
| Single quote, one client | Good | Good | Good |
| Variations, combined doc | Has to stitch separate proposals together | Native | Possible, unqueryable |
| Revisions | Copies (SR-1005.2) | Versions, no copies, real diffs | Copies |
| Change orders / win → order | Lines copied across rows | Stable line ids | No line identity |

**Chosen: B.** James confirmed variations are common and go out sometimes combined, sometimes separate ("depends if it radically changes the product"). Only B serves both from one source. A + a group column was considered: it handles separate documents but not combined ones, and keeps copy-per-revision. C fails change-order line matching.

**Bid vs project:** a won bid creates a project (`projects.bid_id`), matching today's won-proposal → project flow. Not merged: the back office assumes a project is won work.

## 5. User experience

### 5.1 Where it lives
- Sidebar: **Bids** replaces "new proposal" as the way to start a quote. Legacy proposals stay reachable in the existing Proposals list and editor, read-mostly.
- Route `/bids` (list) and `/bids/:id` (workspace).

### 5.2 Bids list
```
Bids                                                  [+ New bid]
Search…   Status: All ▾
──────────────────────────────────────────────────────────────────
Henderson Conf Rooms   Turner      2 variations   $52.4k–$61.9k   Sent v3    Due Dec 9
Lakeview MS Gym        Gilbane     1 variation    $118.2k         Draft      ⚠ 2 flags
```
Pipeline shows a bid once, at its highest variation.

### 5.3 New bid
Click **New bid** → a drop zone. Dropping files creates the bid immediately (name from the first file; editable). Client and project name are filled by the AI from what it reads (request email, quote header) and confirmed by the dealer.

### 5.4 Bid workspace
```
Henderson Conference Rooms · Turner Construction · Due Dec 9          v3 ▾   [Preview] [Send]
[ Fabric $52,410 ] [ Glass $61,880 ] [+ Variation]
┌─ Files ───────────────┬─ Lines & pricing (Fabric) ──────────────┬─ Chat ─────────────────┐
│ Hufcor Q-4471.pdf     │ ⚠ Lines sum $41,212; quote says $41,612 │ You: 30% on product,   │
│  quote · ✓ checked    │ Base bid                                │ 5 installers 3 days    │
│ Hufcor Q-4502.pdf     │  Panels 632, 14 ea      $28,140 → $36,582│ at $200, labor +20%    │
│  quote · Glass        │  Track ST-4, 62 lf       $6,820 →  $8,866│                        │
│ A-201 plans.pdf       │  ...                                    │ AI: Labor 5×$200×3 =   │
│  drawing              │                                         │ $3,000, sold $3,600 …  │
│ [drop more]           │ Labor  $3,000 → $3,600                  │ Total $57,389, profit  │
│                       │ Freight $1,022 at cost                  │ $12,777 (22.3%).       │
│                       │ Total $57,389 · Profit $12,777 · 22.3%  │ [Apply] [Change]       │
└───────────────────────┴─────────────────────────────────────────┴────────────────────────┘
```
- **Files:** each with its classification (quote / drawing / spec / photo / other, correctable), which variation it feeds, and its check status.
- **Lines & pricing:** cost → sell per line; flags pinned on top; lines marked `needs_review` are highlighted with the source citation (page/row) on hover. Lines can be edited inline (that edit is itself a pricing step or a line correction recorded in the version).
- **Chat:** proposals from the AI come with **Apply / Change**. Nothing changes until Apply.
- **Preview:** the proposal engine renders the current version in the dealer's style; select-to-edit text works as today.
- **Version menu:** timeline with diffs ("v2 → v3: product markup 30% → 25%, freight removed, total −$3,120, margin 22.3% → 17.8%").

### 5.5 Adding a variation
"+ Variation" → drop the second manufacturer quote → new tab with its own lines. The chat offers to copy the pricing steps from the other variation ("Use the same 30% markup and labor as Fabric?"). It never copies costs.

### 5.6 Send
```
Send Henderson Conference Rooms (v3)
Variations:   [x] Fabric  [x] Glass
Format:       (•) One proposal, both side by side   ( ) Separate proposal per variation
To:           Turner Construction – Mike Ross   [+ recipient]
Deposit:      30% on signature
              [Preview each]   [Send for signature]
```
- Blocked with a reason if any line is `needs_review` with an unresolved totals flag, or `needs_reprice`.
- Creates one `proposals` row per (recipient × document) from the chosen version; then the existing signing flow.

### 5.7 Signing
- Separate documents: today's signing page unchanged. Signing one marks sibling proposals of the bid lost.
- Combined document: signing page shows the variations with totals; the client picks one (radio, required), then signs. Chosen variation recorded on the signature.

### 5.8 Revisions and product changes
- Price changes: chat → new version → resend.
- Product change ("panels 4–6 glass instead of fabric"): AI marks affected lines `needs_reprice`, writes a re-quote checklist for the estimator; Send is blocked. When the new manufacturer quote is dropped, lines are matched to the old ones (part number + tag + description; asks when unsure), unchanged lines carry over exactly, the bid's pricing steps re-apply, new version.

### 5.9 Win
Signed → bid `won`, chosen variation `selected`, others archived, other recipients' proposals lost. **Create project** (existing flow) makes a project and sales order from the won version's lines. Order lines keep `source_bid_line_id`.

## 6. Files in

| Type | How it's read | Where |
|---|---|---|
| PDF | Sent to Claude as a document; JSON out, validated with Zod; citations (page + quoted text) per line | edge function `bid-ingest` |
| Images (JPG/PNG/HEIC→JPG) | Same as PDF, as image | `bid-ingest` |
| SIF | Existing parser [src/lib/sif/](../../../src/lib/sif/), no AI | shared code |
| XLSX / CSV | Read cells in code. First time for a manufacturer: AI proposes a column mapping, dealer confirms, saved on the manufacturer profile. After that, no AI. | `bid-ingest` |
| DOCX | Text via `mammoth` (installed), then the PDF/text extraction path | `bid-ingest` |
| ZIP | Unpacked; each file goes through the table again | `bid-ingest` |
| Anything else | Stored, classified "other" | — |

Every file is first **classified** (quote / drawing / spec / photo / request / other) by a small model call. Only quotes are extracted. Drawings and specs are stored for reference (and may feed the proposal's scope wording later).

**Totals check (required):** sum of line `net_ext_cents` must equal the stated subtotal exactly; each line's quantity × unit cost must equal its extended cost (±1 cent); line count vs document. Any miss → flag on the bid and lines `needs_review`. A dealer can resolve a flag by correcting lines or by explicitly accepting the difference (recorded with who and why).

## 7. Pricing engine

- One pure TypeScript module, integer cents, used by the browser (live preview) and the edge functions (authoritative recompute on save/send). Server never trusts browser totals.
- Lives in `supabase/functions/_shared/pricing/` and is imported by the frontend via a path alias, the same way the proposal engine's shared code is tested from `src/test/`.
- Steps: `markup_pct`, `target_margin_pct`, `labor`, `fixed_line`, `per_unit_charge`, `discount`, `freight`, `round`, `target_total`, `override_line` (spec §5.2), plus `tax` (see §14). Scopes: all product, manufacturer, category, product type, spec section, lines, **variation**.
- Steps stored in order on each version; recompute is deterministic.
- Rounding: per-line sell rounded to the cent, totals summed from rounded lines (what the client sees adds up).

## 8. AI harness

Narrow calls, each with its own prompt, schema and validation (spec §12). No single do-everything prompt.

| Call | Model | Input | Output |
|---|---|---|---|
| Classify file | Haiku 5.5 | first pages / filename | `{kind, confidence, variation hint}` |
| Extract quote | Sonnet 5.5 | PDF / image / text + manufacturer profile notes + product type pack hints | lines + stated totals + citations (JSON, Zod-validated, one retry on invalid) |
| Map spreadsheet columns | Haiku 5.5 | header rows | column → field mapping |
| Pricing chat | Sonnet 5.5 | bid summary (lines, current steps, totals), pack labor methods, chat history | tool calls only (below) + short reply |
| Change interpreter | Sonnet 5.5 | change request + lines | lines to mark `needs_reprice` + re-quote checklist |
| Line matching | Haiku 5.5 | old vs new lines that code couldn't match | proposed pairs with reasons |

**Chat tools** (the agent's only way to affect anything; code validates and applies):
- `propose_steps(steps[])` → code computes the result, returns the math; UI shows Apply/Change.
- `ask(question)` → required when inputs are missing, markup vs margin is ambiguous, scope is ambiguous, or steps conflict.
- `mark_needs_reprice(lineIds, reason)`, `set_line_fields(lineId, {productType, specSection, tag})`, `add_line(variationId, fields)` for add-ons the client asks for (cost must come from a manufacturer document or the dealer, never the model).
- `get_history(contactOrCompany)` → past steps for this client, for suggestions.

The model never sees a tool that writes a price directly. All costs come from lines; all sells come from steps.

**Product type packs:** rows in `product_type_packs` (system rows + dealer rows). Each holds labor methods (per day / per panel / per lf), standard exclusions and clarifications, CSI sections, classification keywords, extraction hints. Seeded: operable wall, demountable wall, glass front, furniture. The prompts read the pack for each line's product type; no prompt names a product type in code.

**Usage:** every call logged with model, tokens, cost, seconds (extend `proposal_ai_usage` with `bid_id` and `call`).

## 9. Database

> **As built (2026-12-04, James):** bids folded into proposals before the first production push. There is no
> `bids` table: quoting-flow proposals are `proposals` rows (`proposal_source = 'quote'`, statuses
> `Draft/Submitted/Won/Rejected`, `archived` boolean) with new columns `contact_id`, `company_id`, `due_date`,
> `current_version_id`, `won_variation_id`. Children are `proposal_variations`, `proposal_files` (was
> `bid_documents`), `proposal_lines`, `proposal_versions`, `proposal_messages`; every `bid_id` is `proposal_id`
> and `bid_line_id` is `proposal_line_id`. The engine's rendered documents are `proposal_renders`. `bids.project_id`
> is dropped in favour of `projects.proposal_id`. Work orders are `site_visits`. Below is the original design;
> [DATABASE.md](../../architecture/DATABASE.md) is current.

### 9.1 Add

```
bids
  id, organization_id, bid_number (allocate_document_number), name,
  contact_id → contacts, company_id → companies, site_address, due_date,
  status ('draft','sent','won','lost','archived'),
  current_version_id → bid_versions, won_variation_id → bid_variations,
  project_id → projects, created_by, created_at, updated_at

bid_documents          -- parse results for an attachment (the file itself is in attachments)
  id, organization_id, bid_id, attachment_id → attachments,
  variation_id → bid_variations (nullable),
  kind ('quote','drawing','spec','photo','request','other'), kind_confirmed bool,
  parser ('sif','sheet','ai','none'), status ('pending','parsed','failed','needs_review'),
  manufacturer_profile_id → manufacturer_profiles (nullable),
  stated_totals jsonb   -- {subtotal_cents, freight_cents, tax_cents, total_cents}
  check_result jsonb    -- {ok, diffs[], accepted_by, accepted_reason}
  extraction jsonb      -- raw validated model output, for audit and re-runs
  error text, created_at

bid_variations
  id, organization_id, bid_id, name, sort, status ('active','selected','archived'), created_at

bid_lines
  id, organization_id, bid_id, variation_id, source_document_id → bid_documents,
  source_ref jsonb      -- {page, quote} or {row} or {sif_record}
  manufacturer, manufacturer_code, part_number, description, options text[], tag,
  product_type, spec_section, quantity numeric(12,3), unit,
  list_unit_cents bigint, discount_pct numeric(6,3),
  net_unit_cents bigint, net_ext_cents bigint,
  category ('product','freight','labor','fee','other'),
  status ('ok','needs_review','needs_reprice'), confidence numeric(3,2),
  supersedes_line_id → bid_lines (set when a revised quote replaces it),
  removed_at timestamptz, created_at, updated_at

bid_versions
  id, organization_id, bid_id, number int, parent_id → bid_versions,
  snapshot jsonb        -- variations and lines as of this version (Zod schema shared)
  ops jsonb             -- ordered pricing steps
  totals jsonb          -- per variation: cost, sell, profit, margin
  message_id → bid_messages, reason text, diff jsonb, created_by, created_at
  UNIQUE (bid_id, number)

bid_messages
  id, organization_id, bid_id, role ('user','assistant','tool'), content text,
  proposed_ops jsonb, state ('proposed','applied','rejected') null,
  version_id → bid_versions, model, input_tokens, output_tokens, cost_usd, created_by, created_at

bid_recipients
  id, organization_id, bid_id, contact_id, company_id, display_name,
  adjust_op jsonb (nullable, flagged in UI), status ('pending','sent','won','lost'), created_at

product_type_packs
  id, organization_id (NULL = system), key, name, csi_sections text[], keywords text[],
  labor_methods jsonb, exclusions text[], clarifications text[], extraction_hints text,
  UNIQUE (organization_id, key)

manufacturer_profiles
  id, organization_id, name, aliases text[], product_types text[],
  sheet_mappings jsonb, extraction_notes text, created_at, updated_at
```

All tables: RLS on, `is_active_member(auth.uid(), organization_id)` for read/write, delete limited with `has_org_role(..., ARRAY['Admin','Owner'])` where it matters. `bid_versions` is insert-only (no update/delete policy) so history can't be rewritten. System `product_type_packs` rows readable by all, writable by none.

### 9.2 Change

| Table | Change | Why |
|---|---|---|
| `proposals` | + `bid_id`, `bid_version_id`, `bid_recipient_id`, `variation_ids uuid[]`, `layout ('combined','single')` (all nullable) | A proposal = one document from one version for one recipient. Null on legacy rows. |
| `proposal_signatures` | + `chosen_variation_id` | Combined documents: which variation the client signed. |
| `attachments` | `entity_type` CHECK + `'bid'`; `document_type` CHECK + `'sif'`, `'spreadsheet'`, `'request'` | Bid files reuse the existing file table and storage. |
| `projects` | + `bid_id` | Link won bid → project. |
| `order_lines` | + `source_bid_line_id` | Order lines trace to the bid line they came from. |
| `proposal_ai_usage` | + `bid_id`, `call` text | One usage log for all AI calls. |
| `proposal_versions` | + `bid_id`; `proposal_id` nullable | Wording edits belong to the bid and carry across versions and recipients. |
| new view `pipeline_items` | bids + legacy proposals with no bid | Dashboards stop double-counting a bid sent to several recipients. |

### 9.3 Remove

| Item | Evidence | Action |
|---|---|---|
| `quotes` table (old wizard: `wall_details`, `labor_details`) | No `.from('quotes')` in `src/` or functions | Drop |
| `parse-quote` edge function and `src/services/proposalImport/openAIParser.ts` | Old generic extractor, replaced by `bid-ingest` | Delete after `bid-ingest` ships |
| `prototypes/proposal-engine/` (early engine prototype) | Superseded by the real engine; the wizard/library prototype was never brought onto this branch | Delete in Sprint 6 |
| `docs/plans/WALL_CONFIGURATOR_PLAN.md`, `AI_TEMPLATE_AUTHORING_PLAN.md` | Superseded | Delete; update CLAUDE.md index |

**Kept, not touched now:** `proposals.form_data` and the legacy editor (legacy proposals), `ai_messages` / `ai_suggestions` / `ai_agent_runs` and the `ai-workflow-agent` (they serve the legacy editor; revisit once bids replace it), `products`, `forms`, `document_templates`, `proposal_kits` (becomes the proposal-style setting), `proposal_versions` (engine template history per proposal document).

## 10. Settings

New group **Quoting** in [settingsTabs.tsx](../../../src/components/features/settings/settingsTabs.tsx):

| Tab | Contents | Source |
|---|---|---|
| **Proposal style** | Upload 1–5 past proposals → AI drafts rules → up to 5 questions → locked text (terms, acceptance) → "Try it". Editable rules. | Port of prototype `setup*` into `proposal_kits` |
| **Terms & deposit** | Default deposit %, payment terms, validity days, warranty text | `proposal_kits.locked_blocks` + a few org fields |
| **Product types** | List of packs; view system packs, add/edit dealer packs (labor methods, exclusions, CSI sections) | `product_type_packs` |
| **Manufacturers** | Auto-created as quotes come in; aliases, saved spreadsheet mappings, extraction notes | `manufacturer_profiles` |
| **Guardrails** | Margin floor warning (warns, never blocks). Also settable by chat. | org setting |

No markup defaults screen: suggestions come from history (spec §5.5).

## 11. Test bench

- `fixtures/quotes/<case>/` holds James's sample files plus `expected.json` (lines, stated totals, and optionally the total the dealer actually sent).
- `npm run bench:quotes` runs each through classify → parse/extract → totals check against the real edge-function code (Deno, local) and prints per case: lines matched, totals check pass/flag, fields wrong, cost, seconds.
- Pass bar (spec §9 phase 0): every case either reconciles exactly or is flagged. Zero silent mismatches.
- First run creates `expected.json` drafts from the extraction; James corrects them once; after that they're regression fixtures.
- Sample files from the other company's real jobs stay out of git (gitignored folder) unless James says otherwise.

## 12. Sprints

Each sprint ends with something James can click or run.

**Sprint 0: Test bench and extraction (proves the risky part first)**
- Fixtures folder, bench script, classify + extract + totals check as shared code.
- Run on James's samples; fix prompts until the pass bar holds.
- Exit: bench report on real quotes.

**Sprint 1: Bids and files**
- Migration: `bids`, `bid_documents`, `bid_variations`, `bid_lines`, `manufacturer_profiles`, `product_type_packs` (+ seeds), attachment CHECKs, RLS. Regenerate types.
- `bid-ingest` edge function (all file types in §6).
- Bids list, new bid drop zone, workspace with Files + Lines panels (no chat yet), flags, inline line correction, accept-difference.
- Exit: drop a real quote, see checked lines.

**Sprint 2: Pricing engine and chat**
- Shared pricing module (cents, all steps, tests per step incl. margin vs markup, rounding, back-solve, ordering).
- `bid_versions`, `bid_messages`; `bid-chat` edge function with the tools in §8; clarify rules; Apply/Change; version timeline + diffs.
- Scripted conversation tests (missing days, markup vs margin, ambiguous scope, conflicts).
- Exit: price a real quote by chat end to end.

**Sprint 3: Proposal out and signing**
- Proposal engine reads a bid version: new `buildView` from version snapshot, generic line view (description + options) instead of wall-specific fields; prompt reads pack + kit instead of "operable wall dealer".
- Send dialog (single recipient, single variation first), proposals rows from version.
- Engine HTML → PDF function; `send-for-signature` / `submit-signature` moved onto it; copies to Storage and Drive (§12a).
- Quoting settings: Proposal style (port setup), Terms & deposit, Guardrails.
- Exit: a real quote goes out for signature.

**Sprint 4: Variations**
- Variation tabs, add variation from a second quote, copy steps across.
- Combined vs separate at send; combined layout in the engine; signing page variation picker; sibling-lost rule.
- Exit: Fabric vs Glass sent both ways and signed.

**Sprint 5: Revisions and product changes**
- Change interpreter, `needs_reprice`, send block, re-quote checklist.
- Revised quote → line matching (code first, AI for leftovers, dealer confirms) → carry-over → new version.
- Change orders on won bids (§12b): log, reopen, new version, sign, delta to back office.
- Exit: a product change goes through without retyping, before and after signing.

**Sprint 6: Win, recipients, cleanup**
- Win → project + sales order from version lines (`source_bid_line_id`).
- Recipients UI (several GCs), per-recipient adjustment flagged.
- `pipeline_items` view; dashboard reads it.
- Removals from §9.3 and the Google Docs proposal functions (§12a); docs (DATABASE, PROPOSALS, EDGE_FUNCTIONS, LOCAL_DEV, CLAUDE.md index).
- Exit: full loop from upload to project.

## 12a. Documents, PDF and storage (James, 2026-12-02)
- **Google Docs leaves the proposal path.** The inline AI editor (proposal engine preview with select-to-edit) is where wording is edited, embedded in the bid workspace.
- **PDF comes from the engine:** HTML → PDF (headless Chrome function, per PROPOSAL_ENGINE_PLAN export section). `send-for-signature` and `submit-signature` switch from the Google export to this PDF; signature placement uses markers the engine writes.
- **Copies go to the dealer's storage:** every sent and signed PDF is saved in Supabase Storage, then copied to the dealer's Google Drive (existing Google OAuth) if connected. Dropbox is listed in Integrations but not built; it's added the same way later.
- `generate-google-doc`, `check-google-doc` and the Google template variables are removed once bids sign their own PDFs (Sprint 6 cleanup). Google OAuth stays for Drive copies.

## 12b. Change orders (James, 2026-12-02)
A change order is a **logged status on the bid, not a separate document flow**.
- On a won bid, **Create change order** logs it (title, who asked, when) and reopens the bid for revision: bid status `change_order`.
- The dealer uploads the new manufacturer quote or chats, exactly like any revision. That creates new versions.
- The new version is sent and signed like any proposal. Its proposal shows the change against the signed version (old vs new lines, delta).
- On signing, the change order is logged as approved with its cost and sell deltas, and the delta lines go to the back office as their own scope (existing `change_orders` → `resulting_sales_order_id` pattern).
- `change_orders` gains `bid_id`, `from_version_id`, `to_version_id`.

## 13. Decided by James
- Approach B (bid layer). Variations are common; sent combined or separate depending on how much the product changes.
- "Variation" is the term (not "option", which means a product option on a line).
- Wizard replaced by upload + chat. Configurator/library work parked permanently.
- Start a bid with any file type.
- Build on a new branch off `github/develop`; keep `feature/proposal-engine` as is.
- No alternates: add-ons are settled by the dealer before sending, via chat, as a new version (option C).
- Move off Google Docs: engine PDF and signing are built in this plan; copies go to Drive (Dropbox later).
- No live customers on the current proposal flow: Bids replaces "New proposal" outright, no feature flag.
- Change orders are a logged status that reopens the bid for new versions (§12b).

## 14. My calls (James to check)
- Won bid creates a project and links to it; not merged.
- Versions are bid-wide (one counter per bid), not per variation.
- Bid files stored in the existing `attachments` table; parse results in `bid_documents`.
- Integer cents for all new money columns; legacy stays as is.
- Legacy proposals are not migrated.
- Sprint 0 is the test bench, before any UI.
- Models: Haiku 5.5 for classify / mapping / matching, Sonnet 5.5 for extraction and chat.
- XLSX parsing library: SheetJS (from its official CDN build) in the edge function; ZIP via `fflate`.
- **Proposal wording edits belong to the bid**, not to a sent proposal: select-to-edit changes and locked-text overrides carry across bid versions and recipients. `proposal_versions` gains `bid_id` and `proposal_id` becomes nullable; when only numbers change, the engine refills without an AI call (it already does).
- **Amounts not tied to one line** (labor, fixed lines, freight, per-unit charges, discounts, rounding, target-total adjustments) become their own order lines on win, with no `source_bid_line_id`: labor as `self_perform`, freight as `pass_through`. Never spread across product lines, which would hide real cost.
- **Recipient price adjustment** is recomputed at send and stored on that recipient's proposal row (`total_value` + a totals JSON), labelled in the UI as an adjustment on top of version N. The version stays the single source; the adjustment is one flagged step on top.
- **Send is blocked by any `needs_review` line**, low confidence included. The dealer clears it by confirming or correcting the line (one click). Also blocked by `needs_reprice` and by unaccepted totals flags.
- **Tax** is a code-calculated `tax` pricing step (rate from the client company's `default_tax_rate`, overridable by chat); off unless set. The manufacturer quote's own tax line is cost-side only.
- **Branch:** `feature/bid-quoting`, cut from `github/develop` with the 12 proposal-engine commits cherry-picked (no prototype commits). `feature/proposal-engine` is kept untouched as the fallback. Prototype setup code is ported from there in Sprint 3.
- **SIF and spreadsheet parsers** are built in the order James's sample files need them; if the samples are all PDFs, they move to a later sprint.

## 15. Open questions
1. Sample quotes: which files does James have (formats, manufacturers, how many), and does he have the proposals the company actually sent for the same jobs?
2. Do dealers say "variation", or something else?
3. Spec §11.1: do variations ever share lines (same track and labor, different panels)? Current design: no, each has its own lines.

## 16. Dashboard assistant (James, 2026-12-03)

The dashboard leads with one box: **"Ask anything, or drop a manufacturer quote."** James chose answers **and** actions on day one.

- **Drop a file** → the existing new-bid flow (create bid, upload, ingest), then open the bid.
- **Ask** → edge function `ask`: Sonnet 5.5 with tool use. Read tools run with the caller's RLS client and return rows; the reply links every record it used.
  - Read tools: `search_records(query)` across bids, proposals, projects, contacts, companies; `list_bids({status?, due_before?})`; `get_bid(id)` (variations, lines, current version totals); `list_jobs({late?})`; `list_orders({late?, unacknowledged?})`; `get_schedule({from, to})`.
- **Act** → action tools never execute inside the function. They return a proposed action (type, one-line summary, params) that the dashboard shows as a card with **Confirm** / **Cancel**; only Confirm runs it, from the browser, through existing services:
  - `create_bid(name)`, `create_task(title, due?, project_id?)`, `set_bid_status(bid_id, won|lost)`, `draft_email(to, subject, body)` (copy / open mail client; never sends), `open_bid_chat(bid_id, instruction)` (opens the bid workspace with the instruction in its chat — prices still change only through the bid chat's Apply).
- Conversation lives in the page session (not stored) for day one; usage logs to `proposal_ai_usage` with `call: 'ask'`.
- Below the box: **Needs you** (bids with blockers, proposals pending approval, back-office attention items), **Open bids** (count and pipeline, counted once per bid), **Jobs in flight**. The $0 metric cards go.
- Brand: white page, cream accent surfaces, coral primary, charcoal text (PRODUCT.md).

## 17. One list: Proposals (James, 2026-12-03)

Bids and proposals are one thing to the dealer. The UI shows a single **Proposals** list (the bids list, with legacy proposals merged in and tagged), one sidebar item, and the word Proposal everywhere. Underneath, `bids` stays the working job and each `proposals` row is one sent document (a version, to a recipient, signed or not), shown inside the proposal as its Sent history. New bids use the dealer's own proposal numbering. Sprint 3 (send and sign) comes right after the dashboard assistant.

## 18. Create proposal is a chat (James, 2026-12-03)

- **Create proposal** creates an empty proposal immediately and opens its workspace. No file is required first.
- **Layout:** the AI chat on the left (~55%), a right sidebar with tabs **Files · Lines · Proposal** that updates live as the chat works (Claude with an artifact panel).
- In the chat the dealer attaches files (paperclip, drop, paste) and says what they want. Uploads go through bid-ingest; the chat then reports what it read (lines, totals check, flags) and asks what's next. The same chat prices (Apply cards), names the proposal, sets the client, project and due date (confirm cards), and starts variations ("add a glass option" → asks for that quote).
- **Proposals table:** a new proposal shows like a legacy version group: the parent row is the proposal number; its **variations** are numbered sub-rows (1001.1 Fabric, 1001.2 Glass), each with its own total and status. Price revisions (v1→v2) stay inside a variation as history, not table rows.

## 19. Back office scope for Division 10 quoting (James, 2026-12-03)

- **Remove ordering:** sales orders, order lines and order_line_events, vendor POs and PO lines, acknowledgments / price variance, observed vendor discounts, spec-revision import — tables, screens, sidebar entries, services and hooks.
- **Keep:** companies, attachments, project hub (notes, activity), change orders, document numbering, crews; **delivery** (shipments, tracking, receiving) and **install** (work orders, Schedule).
- **Re-plumb** what's kept off ordering: shipments, receipts and work orders attach to the project (job); their lines reference the won proposal's `bid_lines`; received / installed quantities are summed from receipt and work-order lines (no event log); change orders reference the bid version they produced instead of a resulting sales order.
- Done together with "signed proposal → job" (Sprint 6), since kept features need the won lines. Because none of these tables exist on production yet, the back-office migration is rewritten (core + delivery + install on the new shape) rather than amended; until then it is not applied to production.

## 20. Change orders are events, not a status (James, 2026-12-03; replaces §12b's status)

- A won proposal stays `won`. There is no `change_order` bid status.
- **Create change order** on a won proposal logs it (title, requested by, when) and starts a new version from the current signed version; the dealer revises it as usual (upload the new manufacturer quote or tell the chat).
- `change_orders` links `bid_id`, `from_version_id` (the signed version) and `to_version_id` (the revision), with `cost_delta_cents` / `sell_delta_cents` computed from the two versions, and its own small lifecycle: `open` (being revised) → `sent` → `signed` | `declined`.
- The revision is sent and signed like any version; when signed it becomes the current contract version and the change order is `signed`. The earlier signed version stays in history.

## 21. Proposal lifecycle and locking (James, 2026-12-03)

- Statuses (UI words): **Draft → Submitted → Won | Rejected** (stored as draft / sent / won / lost; archived stays as a hidden state).
- Everything starts in **Draft** (editable). From Draft the dealer can **Send for submission** (→ Submitted, via the Send flow) — and on a won proposal, **Create change order** (§20).
- **Won and Rejected are set from the Proposals table** Status dropdown on the row (same control as legacy proposals; bulk status too), not inside the workspace. Draft → Submitted is not set from the table (it happens by sending).
- **Won or Rejected locks the proposal:** no uploads, no line edits, no chat Apply, no variation changes; the chat shows history read-only with a banner ("Won on {date} — locked. Start a change order to revise." / "Rejected — locked."). Enforced in the database too (bid_lines / bid_documents / bid_versions writes refused for won/lost bids), not only in the UI.
- The only way to revise a won proposal is a change order, which creates a new version on top of the signed one.
