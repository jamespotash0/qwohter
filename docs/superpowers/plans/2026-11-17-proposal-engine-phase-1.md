# Proposal Engine Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `proposal-engine` edge function that turns a saved proposal into a validated, versioned HTML proposal on Anthropic, with instant refills for value changes and block patches for structural changes.

**Architecture:** All logic is pure TypeScript in `supabase/functions/_shared/proposal-engine/`, using relative `.ts` imports only (no `@/`, no Deno or Node APIs), so Deno runs it and Vitest tests it from `src/test/proposal-engine/`. `supabase/functions/proposal-engine/index.ts` is thin wiring: auth, database reads and writes, storage, the Anthropic SDK, all passed into one pure `generate()` orchestrator. The prototype in `prototypes/proposal-engine/` (`engine.mjs`, `server.mjs`, `engine.test.mjs`) is the reference implementation to port.

**Tech Stack:** Deno edge functions (Supabase), `npm:@anthropic-ai/sdk@0.71.2`, Postgres + RLS, Vitest (jsdom).

**Spec:** `docs/plans/PROPOSAL_ENGINE_PLAN.md` (phase 1 row, "The contract", "Edits are patches, not rewrites", "Data model", "Pricing and cost control").

## Global Constraints

- Branch: `feature/proposal-engine`. Commit there only. Never push, never deploy functions, and never run migrations against the remote (production) project. Local Supabase only (`supabase start` needs Docker running).
- Models: drafts `claude-sonnet-5-5`, patches `claude-haiku-5-5`, both `output_config.effort: 'medium'`. Never Fable, never Opus. No refusal fallbacks. No OpenAI in new code.
- Over budget (org month spend ≥ $2 × active seats): drafts also use `claude-haiku-5-5`. Never block generation for budget.
- Prices per 1M tokens `[input, output, cache read, cache write]`: haiku-5-5 `[0.10, 0.50, 0.01, 0.125]`, sonnet-5-5 `[2, 10, 0.10, 2.5]`.
- The model never types a digit in visible text. All values are slots filled by code (spec, "The contract").
- Files ≤ 500 lines. Comments: one or two lines, explain why (CLAUDE.md).
- `prototypes/proposal-engine/samples/*.pdf` holds a customer's real proposal: add it to `.gitignore`, never commit it, and use no real client names in test fixtures.
- Update docs in the same task as the change (CLAUDE.md "Documentation Maintenance").

## Review Focus

1. **Removing an item must not shift other items' values.** Slots are keyed by product id (`{{items.p_7.price}}`), never by index. Test in Task 3.
2. **A proposal with no pricing summary, or a product with no pricing line**, renders with the price slot showing `$0.00`, never throws. Test in Task 3.
3. **A patch that names an unknown block id, or leaves a template with duplicate block ids**, is rejected by validation and the previous version stays. Test in Task 4.
4. **Org with no proposal kit** gets a 409 with "Set up your proposal kit first", with no model call. Test in Task 6.
5. **Two generations racing on one proposal** must not both write version N: the unique constraint rejects the second, which returns 409 "A newer version was just created. Try again." Test in Task 6.

---

## File Structure

```
supabase/functions/_shared/proposal-engine/
  types.ts        ProposalView, ItemView, EngineResult, Patch, ModelCall types
  format.ts       money, numberWords, counted, fmtDate, article, countUnit
  slots.ts        slot grammar: parse, lookup, render (fills slots + locked blocks)
  validate.ts     contract checks on a template
  view.ts         buildView(proposal row, org) -> ProposalView
  patch.ts        blocks(), applyPatch(), needsModel()
  prompt.ts       system text, draft/patch messages, output parsing
  generate.ts     orchestrator (refill | patch | draft), retry, model choice, cost
supabase/functions/proposal-engine/index.ts   auth + IO wiring
supabase/migrations/20261117000000_proposal_engine.sql
scripts/proposal-kit-seed.mjs                 dev: load the prototype kit into a local org
src/test/proposal-engine/*.test.ts            one test file per shared module
```

---

### Task 1: Formatting and slot rendering

**Files:**
- Create: `supabase/functions/_shared/proposal-engine/types.ts`, `format.ts`, `slots.ts`
- Test: `src/test/proposal-engine/slots.test.ts`
- Modify: `.gitignore` (add `prototypes/proposal-engine/samples/*.pdf`)

**Interfaces:**
- Produces:
  - `format.ts`: `money(n: unknown): string` ("$55,524.00"; non-numbers → "$0.00"), `counted(n: unknown): string` ("TWELVE (12)", words to 99, then digits), `fmtDate(iso: string): string` ("Jun 25, 2025", UTC; invalid → input), `article(word: string): 'a' | 'an'`, `countUnit(value: string, unit: string): string`.
  - `slots.ts`: `SLOT: RegExp`, `BLOCK_REF: RegExp`, `lookup(view: unknown, path: string): unknown`, `render(template: string, view: unknown, locked: Record<string, string>): string`.
- Slot grammar: `{{path}}`, `{{path|a}}`, `{{path|count:unit}}`, `{{block:name}}`. Path chars `[\w.-]`.

- [ ] **Step 1: Write the failing tests**

```ts
expect(money(55524)).toBe('$55,524.00'); expect(money(undefined)).toBe('$0.00');
expect(counted(12)).toBe('TWELVE (12)'); expect(counted(3)).toBe('THREE (3)'); expect(counted(150)).toBe('150 (150)');
expect(fmtDate('2025-06-25')).toBe('Jun 25, 2025');
expect(article('Aluminum Track System')).toBe('an'); expect(article('Pre-Drilled Steel Beam')).toBe('a');
expect(article('Unistrut Support Structure')).toBe('a'); expect(article('hour-rated jamb')).toBe('an'); expect(article('STC rating')).toBe('an');
expect(countUnit('1', 'day')).toBe('1 day'); expect(countUnit('3-4', 'day')).toBe('3-4 days');
const view = { items: { p_7: { trackSystem: 'Aluminum Track System', price: '$55,524.00' } }, lead: { d: '1' }, company: { logo: 'data:x' } };
expect(render('<p>using {{items.p_7.trackSystem|a}}</p>', view, {})).toBe('<p>using an <span class="f">Aluminum Track System</span></p>');
expect(render('<p>{{lead.d|count:day}}</p>', view, {})).toBe('<p><span class="f">1 day</span></p>');
expect(render('<img src="{{company.logo}}">', view, {})).toBe('<img src="data:x">');
expect(render('{{block:terms}}', view, { terms: '<p>{{items.p_7.price}}</p>' })).toBe('<p><span class="f">$55,524.00</span></p>');
expect(render('<p>{{x}}</p>', { x: 'a & <b>' }, {})).toBe('<p><span class="f">a &amp; &lt;b&gt;</span></p>');
```

- [ ] **Step 2: Run to verify failure.** `npx vitest run src/test/proposal-engine/slots.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `format.ts` and `slots.ts`, porting `engine.mjs` (`render`, `counted`, `money`, `fmtDate`). `article`: "an" for a leading vowel letter, except prefixes `uni`, `use`, `eu`, `one` → "a". `hour`/`honest`/`heir` → "an". An all-caps first word starting with A E F H I L M N O R S X → "an" (letter names). Locked blocks are inserted before slots are filled. Slots inside tags are filled without the span. The article goes outside the span.
- [ ] **Step 4: Run to verify pass.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `git add .gitignore supabase/functions/_shared/proposal-engine src/test/proposal-engine && git commit -m "Add proposal engine slot rendering"`

### Task 2: Template validator

**Files:**
- Create: `supabase/functions/_shared/proposal-engine/validate.ts`
- Test: `src/test/proposal-engine/validate.test.ts`

**Interfaces:**
- Consumes: `SLOT`, `BLOCK_REF`, `lookup` (Task 1); `ProposalView` (Task 3 defines its fields, but here a structural `{ itemOrder: string[]; items: Record<string, { name: string }> }` is enough).
- Produces: `validate(template: string, view: ProposalView, locked: Record<string, string>): string[]` (empty = valid).

Rules, ported from `engine.mjs` `validate` plus three new ones:
1. No `<script`, `<iframe`, `on*=` attributes or `javascript:`.
2. Each locked block is referenced exactly once; unknown block names are errors.
3. Every slot path resolves to a string. Filters must be `a` or `count:<word>`.
4. Every id in `view.itemOrder` is referenced at least once as `items.<id>.`.
5. No digit in visible text (strip `<style>`, tags, slots and block refs first).
6. **New:** every `data-block="..."` id is unique and matches `[\w-]+`.
7. **New:** each item has a block `data-block="item-<id>"`.
8. **New:** at least one `data-block` exists.

- [ ] **Step 1: Write failing tests.** Port every case from `prototypes/proposal-engine/engine.test.mjs` (typed number, missing item, locked block missing or doubled, unknown slot, slot to an object, script/onerror) using id-keyed paths. Add: duplicate `data-block` → error matching `/duplicate block id "intro"/`; item without `item-<id>` block → `/block "item-p_9" is missing/`; `{{items.p_7.price|bogus}}` → `/unknown filter/`.
- [ ] **Step 2: Run.** `npx vitest run src/test/proposal-engine/validate.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `validate`.** Error strings are written for the model to read in the retry: each names the offending slot, block or nearby text.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add proposal engine template validator"`

### Task 3: View builder over real proposal data

**Files:**
- Create: `supabase/functions/_shared/proposal-engine/view.ts`
- Modify: `types.ts` (add `ProposalView`, `ItemView`)
- Test: `src/test/proposal-engine/view.test.ts`, fixture `src/test/proposal-engine/fixtures/proposal.ts` (3 operable walls with made-up client names; shapes from `FormBuilderContext.tsx:64-171` `Product`/`ProductRawData`, `InfoTab.tsx:167-192`, `src/lib/types/pricing.ts`)

**Interfaces:**
- Consumes: `format.ts` (Task 1).
- Produces: `buildView(row: ProposalRow, org: OrgRow): ProposalView`, where
  - `ProposalRow = { proposal_number: string; form_data: Record<string, any> }`
  - `OrgRow = { name: string; phone_number?: string; fax_number?: string; company_address?: string; website?: string; logo_data?: string }`

```ts
interface ProposalView {
  company: { name; logo; address; phone; fax; website: string };
  proposal: { number; date; validUntil: string };
  info: Record<string, string>;   // every InfoTabData string field, dates via fmtDate
  itemOrder: string[];            // sanitized product ids, in products.items order
  items: Record<string, ItemView>;
  itemCount: { words: string };   // counted(itemOrder.length)
  pricing: { subtotal; tax; total: string;
             sections: Record<string, { name: string; total: string }>; sectionOrder: string[] };
  leadTimes: Record<string, { name: string; duration: string }>;  // keyed by phase id; duration = "3-4 weeks"
  leadTimeOrder: string[];
  misc: Record<string, { label: string; value: string }>;
}
interface ItemView {  // all strings; "" when absent
  name; alias; quantity; unit; description; manufacturer; series; model;
  width; height; thickness; stc; finish; color; trim; face; core;
  trackType; stacking; sealsTop; sealsBottom; panelCount /* counted() */; price /* money() */;
}
```

Key = product id with `[^\w-]` replaced by `_`. Item `price` = sum of `sellPrice` of pricing line items whose `sourceProductId` matches, else `product.pricing.totalPrice`, else 0. Pricing totals come from `form_data.pricing.summary` (`subtotal`, `totalTax`, `grandTotal`), already computed by `calculatePricing` when the Pricing tab saves. The engine never recalculates prices.

- [ ] **Step 1: Write failing tests** against the fixture:
  - `view.itemOrder` equals the 3 sanitized ids; `itemCount.words === 'THREE (3)'`
  - item A `price === '$55,524.00'` (two pricing lines with its `sourceProductId` summing to it)
  - `panelCount === 'TWELVE (12)'`, `stc === '56'`, `width === "48'-2\""`
  - `pricing.total` matches the fixture `summary.grandTotal` formatted
  - lead time phase `duration === '3-4 weeks'`
  - **Review Focus 1:** remove item A from the fixture, rebuild, and item B's `price` under its own id is unchanged
  - **Review Focus 2:** `form_data` with no `pricing` → `pricing.total === '$0.00'` and items `price === '$0.00'`, no throw
- [ ] **Step 2: Run.** `npx vitest run src/test/proposal-engine/view.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `buildView`.** Every leaf is a string. Missing values are `""`, so slot lookup never meets `undefined`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Build proposal engine view from proposal data"`

### Task 4: Block patches and when to call the model

**Files:**
- Create: `supabase/functions/_shared/proposal-engine/patch.ts`
- Modify: `types.ts` (add `Patch`)
- Test: `src/test/proposal-engine/patch.test.ts`

**Interfaces:**
- Consumes: `validate` (Task 2), `ProposalView` (Task 3).
- Produces:
  - `type Patch = { replace: { id: string; html: string }[]; insert: { after: string | null; html: string }[]; remove: string[] }`. Each `html` is one complete top-level element carrying `data-block`.
  - `blockIds(template: string): string[]`, top-level `data-block` ids in order.
  - `applyPatch(template: string, patch: Patch): { template: string } | { error: string }`. `after: null` inserts at the start.
  - `needsModel(prev: ProposalView | null, next: ProposalView): boolean`. True when: `prev` is null; `itemOrder` set differs; `leadTimeOrder` set differs; `misc` key set differs; `pricing.sectionOrder` set differs; or STC goes from all-equal to differing or back. Any other change is value-only and refills.

- [ ] **Step 1: Write failing tests:**
  - replace swaps exactly one block and leaves the other bytes identical
  - insert after `item-p_7` places the new block between the right neighbors
  - remove drops it
  - **Review Focus 3:** replace an unknown id → `{ error: /unknown block "nope"/ }`; insert a block whose id already exists → `{ error: /duplicate/ }`
  - `needsModel`: a price-only change → false; adding an item → true; STC 56/56/56 → 56/52/56 → true; client name change → false
- [ ] **Step 2: Run.** `npx vitest run src/test/proposal-engine/patch.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Find top-level blocks by scanning for `<tagname ... data-block="id"` at nesting depth 0 and matching to its closing tag, counting same-name tags. Templates are model-written HTML with no scripts, so a depth counter is enough. No DOM parser is available in Deno without a dependency.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Add block patches and refill decision"`

### Task 5: Prompts and output parsing

**Files:**
- Create: `supabase/functions/_shared/proposal-engine/prompt.ts`
- Test: `src/test/proposal-engine/prompt.test.ts`

**Interfaces:**
- Consumes: `ProposalView`, `Patch`, `blockIds`.
- Produces:
  - `SYSTEM_RULES: string`. Port `ENGINE_RULES` from `server.mjs` and add:
    - the filters (`|a` for any value preceded by a/an; `|count:unit` for counts next to a unit word)
    - every top-level element carries `data-block`; each item's section is `data-block="item-<id>"`
    - in patch mode, return only changed or new blocks
  - `buildDraftMessages(input: { view; locked: string[]; rulesMd: string; samples: SampleBlock[]; instruction?: string }): { system: SystemBlock[]; messages: MessageParam[] }`
  - `buildPatchMessages(input: { view; locked: string[]; rulesMd: string; samples: SampleBlock[]; template: string; changes: string[]; instruction?: string; selectionBlockId?: string }): same shape`
  - `PATCH_SCHEMA` (JSON schema for `Patch`, `additionalProperties: false` at every level)
  - `parseDraft(text: string): string` (strips fences)
  - `parsePatch(text: string): Patch | { error: string }`
  - `SampleBlock = { title: string; pdfBase64?: string; text?: string }`
- Cache layout: `system` = `[SYSTEM_RULES, rulesMd]` with `cache_control` on the last. The user content starts with the samples, with `cache_control` on the last sample. The view, template and request come after, uncached.

- [ ] **Step 1: Write failing tests:**
  - samples come before the view in the user content, and the last sample block has `cache_control`
  - the patch message includes the template and each change line
  - `selectionBlockId` text appears ("applies to block item-p_7")
  - `parsePatch` on valid JSON returns the patch; on invalid JSON returns `{ error }`
  - `parseDraft` strips a fenced block
- [ ] **Step 2–4:** Run, implement, and pass (`npx vitest run src/test/proposal-engine/prompt.test.ts`).
- [ ] **Step 5: Commit.** `git commit -m "Add proposal engine prompts"`

### Task 6: Orchestrator

**Files:**
- Create: `supabase/functions/_shared/proposal-engine/generate.ts`
- Modify: `types.ts` (add `EngineDeps`, `EngineRequest`, `EngineResult`)
- Test: `src/test/proposal-engine/generate.test.ts` (in-memory fakes for every dep)

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces:

```ts
interface EngineRequest { proposalId: string; instruction?: string; selectionBlockId?: string; redraft?: boolean }
interface ModelCall { model: string; system; messages; jsonSchema?: object }
interface ModelReply { text: string; usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } }
interface EngineDeps {
  loadProposal(id: string): Promise<{ row: ProposalRow; orgId: string; org: OrgRow } | null>;
  loadKit(orgId: string): Promise<{ rulesMd: string; locked: Record<string, string>; samples: SampleBlock[] } | null>;
  latestVersion(proposalId: string): Promise<{ version: number; template: string; view: ProposalView } | null>;
  monthSpend(orgId: string): Promise<{ usd: number; seats: number }>;
  callModel(call: ModelCall): Promise<ModelReply>;
  saveVersion(v: { proposalId; orgId; version: number; template: string; view: ProposalView; source: 'draft' | 'patch' | 'refill';
                   instruction?: string; model?: string; inputTokens: number; outputTokens: number; costUsd: number }): Promise<'ok' | 'conflict'>;
}
type EngineResult =
  | { status: 200; version: number; html: string; source: 'draft' | 'patch' | 'refill'; model?: string; costUsd: number }
  | { status: 404 | 409 | 422; error: string; details?: string[] };
function generate(req: EngineRequest, deps: EngineDeps): Promise<EngineResult>;
function costUsd(model: string, usage: ModelReply['usage']): number;
```

Flow:
1. Load the proposal (404 if missing).
2. Load the kit (409 "Set up your proposal kit first" if missing).
3. `view = buildView`; `prev = latestVersion`.
4. If `prev` exists, there's no instruction, no redraft, `!needsModel(prev.view, view)`, and `prev.template` validates against the new view: refill. Render and save `source: 'refill'`, cost 0.
5. Otherwise, patch when `prev` exists and there's no redraft (Haiku, `jsonSchema: PATCH_SCHEMA`); draft otherwise (Sonnet, or Haiku when `usd >= 2 * seats`).
6. Validate. On failure, retry once with the errors appended. If it fails again, return 422 with `details`.
7. Sum the usage of both calls into the cost.
8. Save version `prev.version + 1` (or 1). A `'conflict'` result → 409 "A newer version was just created. Try again."

- [ ] **Step 1: Write failing tests:**
  - first call → draft on sonnet, version 1
  - price-only change → refill, `callModel` not called, cost 0
  - added item → patch on haiku with `jsonSchema`
  - over budget → draft on haiku
  - invalid first reply, valid retry → 200, cost sums both replies
  - two invalid replies → 422 with `details`, `saveVersion` not called
  - **Review Focus 4:** no kit → 409, `callModel` not called
  - **Review Focus 5:** `saveVersion` returns `'conflict'` → 409 with the exact message
  - `costUsd('claude-haiku-5-5', {input_tokens:1e6, output_tokens:1e6})` → `0.60`
- [ ] **Step 2–4:** Run, implement, and pass (`npx vitest run src/test/proposal-engine`; the whole folder must pass).
- [ ] **Step 5: Commit.** `git commit -m "Add proposal engine orchestrator"`

### Task 7: Database

**Files:**
- Create: `supabase/migrations/20261117000000_proposal_engine.sql`
- Modify: `docs/architecture/DATABASE.md` (new tables, the flag, the bucket)

Contents:
- `alter table organizations add column proposal_engine_enabled boolean not null default false;`
- `proposal_kits (id uuid pk, organization_id uuid unique not null references organizations on delete cascade, rules_md text not null default '', locked_blocks jsonb not null default '{}', updated_by uuid, updated_at timestamptz default now())`
- `proposal_kit_samples (id uuid pk, organization_id uuid not null references organizations on delete cascade, storage_path text not null, filename text not null, mime text not null, created_at timestamptz default now())`
- `proposal_documents (id uuid pk, organization_id uuid not null, proposal_id uuid not null references proposals on delete cascade, version int not null, template_html text not null, view_snapshot jsonb not null, source text not null check (source in ('draft','patch','refill')), instruction text, model text, input_tokens int not null default 0, output_tokens int not null default 0, cost_usd numeric(10,5) not null default 0, created_by uuid, created_at timestamptz default now(), unique (proposal_id, version))`, plus an index on `(organization_id, created_at)`.
- View `proposal_ai_spend_monthly (organization_id, month, cost_usd)` with `security_invoker = true`.
- Private storage bucket `proposal-kit-samples`. Object path `<organization_id>/<filename>`. Policies on `storage.objects`: read for `is_active_member`, write and delete for `has_org_role(... ARRAY['Owner','Admin'])`, keyed on `(storage.foldername(name))[1]::uuid`.
- RLS on all three tables, following `20260819100000_dealer_back_office.sql:122-145`:
  - select: members
  - `proposal_kits` and `proposal_kit_samples` insert/update/delete: Owner/Admin
  - `proposal_documents` insert: members. No update. Delete: Owner/Admin.

- [ ] **Step 1:** Start Docker, then `supabase start && supabase db reset`. Expected: completes with no SQL errors.
- [ ] **Step 2:** In `supabase db reset` output and via `psql "$(supabase status -o env | grep DB_URL | cut -d= -f2-)" -c "\d proposal_documents"`: the unique constraint and RLS are present.
- [ ] **Step 3:** Regenerate types: `supabase gen types typescript --local > src/integrations/supabase/types.ts`. The diff adds only the new tables, view and column.
- [ ] **Step 4: Commit.** `git commit -m "Add proposal engine tables"`

### Task 8: Edge function, seed and end-to-end check

**Files:**
- Create: `supabase/functions/proposal-engine/index.ts`, `scripts/proposal-kit-seed.mjs`
- Modify: `supabase/config.toml` (`[functions.proposal-engine] verify_jwt = true`), `supabase/scripts/functions-secrets.example` (add `ANTHROPIC_API_KEY=`), `docs/reference/ENVIRONMENT.md`, `docs/guides/LOCAL_DEV.md` (edge function table + key), `docs/guides/EDGE_FUNCTIONS.md` (add the function; correct the `_shared` section, which lists files that don't exist), `docs/plans/PROPOSAL_ENGINE_PLAN.md` (status: phase 1 implemented)

**Interfaces:**
- Consumes: `generate`, `EngineDeps` (Task 6). Tables (Task 7).
- HTTP: `POST` with JSON body `EngineRequest`. Auth and CORS follow `export-proposal-pdf/index.ts:16-19, 218-248` (user-JWT client for reads, so RLS scopes the proposal).
  - Returns 403 "The proposal engine is not enabled for this organization" when `proposal_engine_enabled` is false.
  - The response body is the `EngineResult` minus `status`, with HTTP status = `status`.
  - `saveVersion` runs through the user client (members can insert). A Postgres `23505` maps to `'conflict'`.
  - Samples are downloaded from the bucket and passed as base64 PDFs or text.
  - `callModel` uses `new Anthropic().messages.stream({...}).finalMessage()` with `max_tokens: 64000`, `output_config: { effort: 'medium', ...(jsonSchema && { format: { type: 'json_schema', schema: jsonSchema } }) }`.
  - Check `stop_reason`: `refusal` and `max_tokens` → throw, mapped to 502 with the reason.
- `scripts/proposal-kit-seed.mjs <orgId>` (local only; refuses unless the Supabase URL is `127.0.0.1`):
  - upserts `proposal_kits` with `prototypes/proposal-engine/RULES.md` and the two `<template>` blocks from `locked.html`
  - uploads `prototypes/proposal-engine/samples/*`
  - sets `proposal_engine_enabled = true`

- [ ] **Step 1:** `supabase functions serve proposal-engine --env-file .env.functions`. Expected: serving with no type errors.
- [ ] **Step 2:** Seed a local org, create a proposal shaped like the Task 3 fixture via the local app (`npm run dev:local`), then `curl` the function with a user JWT. Expected: 200, `source: "draft"`, `version: 1`.
- [ ] **Step 3:** Change one product price and save; call again. Expected: `source: "refill"`, `costUsd: 0`. Add a product and save; call again. Expected: `source: "patch"`, model `claude-haiku-5-5`.
- [ ] **Step 4: Measure.** Run draft + add-item patch + one instruction patch on 10 local proposals (vary wall count 1–6). Record mean `costUsd` for draft and patch in `docs/plans/PROPOSAL_ENGINE_PLAN.md`, replacing the "estimate" note on patch cost. Expected: patch mean below $0.01.
- [ ] **Step 5:** `npm run lint && npm run build` for touched files only; the backlog is known (do not fix unrelated violations). `npx vitest run src/test/proposal-engine` all green.
- [ ] **Step 6: Commit.** `git commit -m "Add proposal-engine edge function"`
