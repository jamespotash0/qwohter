# Proposal Engine Plan

> **Status:** Phase 1 implemented on `feature/proposal-engine` (the `proposal-engine` edge function,
> tables, and `supabase/functions/_shared/proposal-engine/`). Phases 2–6 not started. The original prototype
> is in `prototypes/proposal-engine/`. Supersedes [AI_TEMPLATE_AUTHORING_PLAN.md](AI_TEMPLATE_AUTHORING_PLAN.md).

## The change

Today a proposal document is a Google Doc template with `{{variables}}` filled by
`generate-google-doc`. It breaks in two ways: the template can't adapt (one wall in the template, three
on the job), and hand edits in Drive are lost or fought over on regeneration.

The replacement: **the AI writes the document, code owns the numbers.**

- An org uploads a few past proposals and writes rules in plain English. No template builder, no variable syntax.
- The wizard stays. It produces the data; pricing still comes from `src/lib/pricing/calculate.ts`.
- The engine (Claude) writes the proposal as HTML from samples + rules + data. Every number in it is a
  slot filled by code, and a validator rejects anything that breaks the contract.
- Users edit by chatting with the document or selecting a passage and asking for a change.
- The HTML exports to PDF (for sending and e-signature) or DOCX (for clients who want Word). Google Docs is turned off and hidden.
- All AI runs on Anthropic.

The goal is speed: **from a spec file or a filled wizard to a sent proposal in about two minutes.**

## What the prototype proved

Tested on the CWS operable-wall proposal (3 walls, add alternates, mixed STC):

- Claude reproduced the sample's voice and layout and adapted it to N walls. It fixed the sample's typos
  and duplicated paragraph, chose a/an correctly, and listed STC per wall when the values differed.
- Every output passed the checks; once, a first draft needed the automatic retry. No price or dimension
  was ever wrong, because the model can't type a number.
- Value-only changes (price, width, date) re-render instantly with no AI call.

Measured cost per AI generation (about 8k cached input and 4.5–10k output tokens):

| Model / effort | $ per generation | Time | Wording quality |
|---|---|---|---|
| Opus 5.5 / medium | ~$0.20 | ~50s | Good |
| Sonnet 5.5 / medium | ~$0.05 | ~25s | Good |
| Sonnet 5.5 / low | ~$0.07 | ~25s | Drops a/an |
| Haiku 5.5 / low–medium | ~$0.005 | ~20s | Sloppier: "the" for a/an, "day(s)" |

Fable is never used.

## Architecture

```
wizard data ──► view builder (code) ──► slot values (formatted by calculate.ts + formatters)
                                             │
org kit: samples + RULES + locked blocks ────┤
previous version + what changed / chat ask ──┤
                                             ▼
                                  engine (Claude) ──► HTML template with {{slots}}
                                             │
                                  validator (code) ── fail → one retry with the exact errors
                                             │
                                  render (code): fill slots, insert locked blocks
                                             ▼
                          versioned HTML ──► preview + chat ──► PDF ──► e-signature
```

### The contract (enforced by code, not the prompt)

Carried over from `prototypes/proposal-engine/engine.mjs`:

1. **No typed numbers.** Any digit in visible text outside a slot or a locked block is rejected.
   Totals, number words ("THREE (3)") and currency all come from code.
2. **Every slot resolves.** An unknown slot is rejected.
3. **Every line item, room or wall appears.**
4. **Locked blocks** (terms, acceptance, signature line) appear exactly once and are never written into the template. A user's chat request may change one for that proposal only, if the kit rules allow it: the model returns the full new text with a reason the user sees, code checks the markup and slots and refuses any added or changed number, and the kit's master text stays untouched. Data changes alone never touch locked text. Numbers written as words count as numbers. When the model declines part of a request (e.g. the rules forbid it) it returns a `note` the user sees, and nothing new is saved if nothing changed.
5. **No scripts, iframes or event handlers.** Previews render in a sandboxed iframe as well.
6. **A rejected result never replaces the current version.**

New in the real build: **grammar slots.** `{{walls.0.header|a}}` → "a Pre-Drilled Steel Beam",
`{{leadTimes.panelInstallDays|days}}` → "1 day". This closes the gap that keeps Haiku from being the default.

### Edits are patches, not rewrites

The prototype regenerates the whole template on every AI update, which is ~5k output tokens. In the real
engine, each block carries an id (`<section data-block="wall-2">`) and the model returns only the blocks it
changes, plus inserts and deletes; code splices them into the current template. This keeps untouched text
identical, which also protects earlier edits.

Measured in phase 1 on 10 local proposals with 1–6 walls (all on the CWS rules and sample):

| Call | Model | Mean cost | Mean time |
|---|---|---|---|
| First draft | Sonnet 5.5 | $0.071 (range $0.040–0.110, rises with wall count) | 34s |
| Patch: wall added | Haiku 5.5 | $0.0025 | 12s |
| Patch: chat request | Haiku 5.5 | $0.0013 | 3.5s |
| Refill: value change | none | $0 | under 0.3s |

Calls run non-streaming with `max_tokens: 20000`: the SDK's stream helper hit the edge runtime's CPU
limit on large drafts.

When the engine calls the model:

| Change | Path |
|---|---|
| Price, dimension, date, quantity, client details | Refill slots: no AI, instant |
| Wall/line/alternate added or removed, spec value that changes wording | AI patch |
| Chat or select-to-edit request | AI patch, scoped to the selected block when there is one |
| First draft, or "start over" | AI full draft |

The chat sends the model the **current template and the new request only**, not the chat history.
Earlier requests are already reflected in the template, so history adds tokens without adding information.

## The org's "proposal kit" (replaces templates and settings)

There's no configuration UI beyond uploading files and a rules box:

- **Samples:** 1–5 past proposals (PDF, DOCX or text) in a storage bucket.
- **Rules:** a markdown document like `prototypes/proposal-engine/RULES.md`. **On first upload, the AI
  drafts it from the samples** (voice, section order, layout, recurring wording), and the user edits it.
- **Locked blocks:** terms, acceptance and the signature line, extracted from the samples by the AI and
  confirmed once by the user. Their wording never passes through the generation model again.
- **Company details and logo:** from the existing org settings.

Onboarding target: upload a past proposal and get a usable first draft of your own proposal in under
5 minutes.

## Data model

```
proposal_kits            org_id (unique), rules_md, locked_blocks jsonb, updated_by, updated_at
proposal_kit_samples     org_id, storage_path, filename, mime, created_at
proposal_versions        org_id, proposal_id, version (unique per proposal), template_html, view_snapshot jsonb,
                         source ('draft' | 'patch' | 'refill'), instruction text,
                         model, input_tokens, output_tokens, cost_usd, created_by, created_at
proposal_ai_spend_monthly  view: org_id, month, cost_usd
organizations.proposal_engine_enabled  boolean, default false
```

(`proposal_documents` already exists and holds proposal attachments, so versions use `proposal_versions`.)

RLS: every table scoped with `is_active_member(auth.uid(), organization_id)`. Kit writes need
`has_org_role(..., ARRAY['Admin','Owner'])`. Samples bucket is per-org, private.

`proposals.google_doc_id` stays in the schema; no code reads it. (`src/utils/proposalCompletion.ts` was removed with the form editor.)

## Pricing and cost control

Subscription pricing doesn't change ($20/seat/month). AI cost has to fit inside it. **Target: AI spend
at or below 10% of seat revenue, about $2 per seat per month.**

Assume 30 proposals per seat per month, each with 1 draft and 6 AI edits:

| Setup | Per proposal | Per seat-month | % of $20 |
|---|---|---|---|
| Sonnet, full rewrites (the prototype as it is) | ~$0.35 | ~$10.50 | 52%. Not viable |
| **Sonnet draft + Haiku patches (measured, phase 1)** | **~$0.08** | **~$2.50** | **~12%** |

Measured with 3 structural patches and 3 chat requests per proposal. The draft is 85% of the cost, so
the remaining lever is the draft: Haiku drafts for orgs over budget (already built), or for every org if
Haiku's drafts hold up with grammar slots. That needs a side-by-side check before it becomes the default.

Guardrails:

- Refill-only path for value changes, which are most edits during pricing.
- Prompt caching on system + rules + samples. They're stable per org, so cache reads cost about a tenth of input.
- Per-org monthly AI budget of $2 × seats, tracked in `ai_usage`. Over budget, everything runs on Haiku.
  **Never block a user from sending a proposal.**
- Usage shown to Owners in Settings → Billing.

## Google Docs: turn off, then remove

1. **Count real usage first:** orgs with `google_oauth_tokens`, and proposals with `google_doc_id` in the last 90 days.
2. Feature flag `google_docs_enabled` (default off for new orgs, on for orgs from step 1). Behind it:
   - `PresentationTab`'s Google mode
   - `IntegrationsTab`, `GoogleDocsConnectDialog`, `GoogleDocsSettingsDialog`
   - `TemplateVariablesReference` (removed 2026-12-10)
3. Existing proposals keep their Google Doc link, read-only, until a new engine version exists.
4. Once e-signature and PDF export run on engine PDFs (phase 3) and the flag has been off for everyone
   for a release, remove:
   - the Google edge functions (`generate-google-doc`, `check-google-doc`, `google-*`)
   - `googleDocsService`, `useGenerateGoogleDoc`, `useDriveFiles`
   - the unmounted Tiptap editor in `presentation/` (done 2026-12-10, with the whole form editor and Forms)
   - the Google section of the privacy policy, and Google OAuth scopes
   - `GOOGLE_INTEGRATION.md` and `GOOGLE_RISC_SETUP.md`

## Export: PDF, DOCX, e-signature

Both exports come from the same rendered HTML of a `proposal_versions` version, in one Vercel function
(Supabase edge functions can't run Chrome):

- **PDF:** headless Chrome via `@sparticuz/chromium`, using print CSS: letter size, repeating table
  headers, no orphaned headings. This is the version that gets sent and signed.
- **DOCX:** HTML → Word via `html-to-docx` in the same function. Word can't reproduce every CSS layout,
  so the base styles stick to what converts cleanly: tables, inline styles, no flex or grid. A DOCX
  is a copy for the client. Edits made in Word don't flow back; changes go through the chat or the wizard.

E-signature:

- **`export-proposal-pdf` and `send-for-signature`** switch from Google's Drive export to this renderer.
- **`export-proposal-pdf` and `send-for-signature`** switch from Google's Drive export to this renderer.
  Everything after that is unchanged: SHA-256 tamper hash, storage, signing tokens, reminders.
- **Signature placement keeps working:** the locked signature block renders the same
  `Signature: ____` marker that `{{SIGNATURE_BLOCK}}` produces today, so the existing pdfjs marker
  detection finds it.

## AI functions: everything on Anthropic

| Function | Decision |
|---|---|
| `proposal-engine` (new) | Anthropic from day one: Sonnet drafts, Haiku patches. |
| `ai-product-extraction` | **Move to Anthropic (Haiku 5.5 first, Sonnet if accuracy needs it), with citations on.** Turns spec sections, RFQs and portal documents into lines (see below). Claude reads PDFs directly, so the multi-pass text pipeline may shrink. Port its existing schema validation unchanged. |
| `parse-quote` | **Move to Anthropic, with citations on.** Little used today, but the portal connector plan routes portal quotes through it. |
| `ai-workflow-agent` | **Retire.** Remove the function, `aiWorkflowService.ts`, `useAISuggestions` and their UI in phase 5. The proposal chat covers document edits. |
| `ai-scheduled-analysis` | Out of scope. Not scheduled in any migration; ignore for now. |

Once nothing calls OpenAI, remove `OPENAI_API_KEY` from `.env.functions` and the Supabase secrets, and
`openai` from `package.json`. Add `ANTHROPIC_API_KEY` to `functions-secrets.example`, ENVIRONMENT.md and LOCAL_DEV.md.

## Where the wall data comes from

Qwohter focuses on operable walls. The dealer configures each wall, the manufacturer confirms and quotes it,
and the price is that quote plus the dealer's labor, freight and markup.

- **Configuration:** the wizard, driven by an AI-drafted, human-approved catalog with a rule checker.
  See [WALL_CONFIGURATOR_PLAN.md](WALL_CONFIGURATOR_PLAN.md).
- **Manufacturer quote:** imported through [PORTAL_CONNECTOR_PLAN.md](PORTAL_CONNECTOR_PLAN.md), with
  citations, and cross-checked against the configuration.
- **Price:** the quoted material price plus labor, freight and markup in the Pricing tab, through `calculate.ts`.

The engine only needs the wizard's data. It works before the configurator exists (free-text fields, as in
the prototype). The configurator makes that data correct. Before drafting, the engine runs the
configurator's rule checker, and errors block the draft.

## The new proposal flow

1. **Start from anything:** drop a spec file, RFQ email or old quote, or start blank. Existing
   extraction (`parse-quote`, `ai-product-extraction`, SIF import) fills the wizard.
2. **Wizard and document side by side** (as in the prototype). Pricing runs through `calculate.ts`. The
   draft starts generating as soon as there's enough data, streamed so text appears within seconds.
3. **Adjust:** change values in the wizard (instant refill), or chat / select-and-ask for wording.
   Each change is a version you can step back through.
4. **Send:** PDF, then e-signature. Same flow, no Drive. DOCX download for clients who want Word.

`PresentationTab` becomes this split view. The Info / Products / Pricing / Lead Times tabs stay as the wizard.

## Phases

| Phase | Ships | Done when |
|---|---|---|
| 0 | Prototype | Done: `prototypes/proposal-engine/` |
| 1 | `proposal-engine` edge function: view builder over real proposal data, validator, grammar slots, block-id patches, refill path, caching, usage logging. Tables above. Org flag `proposal_engine_enabled`. | Validator suite ported to Vitest. Patch cost measured on 10 real proposals. |
| 2 | Presentation tab split view: sandboxed preview, chat, select-to-edit, version history. | A dealer edits a proposal end to end without leaving the tab. |
| 3 | PDF + DOCX export function; `export-proposal-pdf` and `send-for-signature` on engine PDFs; completion rule. | Signed PDF from an engine proposal, marker placement verified; DOCX opens cleanly in Word. |
| 4 | Proposal kit: upload samples, AI-drafted rules and locked blocks, review screen. `ai-product-extraction` and `parse-quote` on Anthropic with citations; source shown on the confirm screen; cross-source conflict flags. | New org goes from upload to first draft in under 5 minutes. Extraction accuracy at least matches gpt-4o-mini on the same files. |
| 5 | Google Docs off by flag for everyone, then removal (list above). Retire `ai-workflow-agent` and its UI; drop OpenAI. Usage and budget in Billing. | No Google or OpenAI calls in production for one release. |
| 6 | Speed path: file → extraction → pricing → streamed draft in one action. | File-to-sent proposal in ~2 minutes on a real job. |

Phases 1–3 are the minimum for a dealer to run proposals without Google. Phase 4 can start in parallel with 2.

## Risks

| Risk | Mitigation |
|---|---|
| Wording mistakes the validator can't see (a/an, plurals, a dropped sentence) | Grammar slots; RULES examples; versions + chat to fix; human review before send |
| Layout drift between versions | Block-id patches keep untouched blocks byte-identical |
| Prompt injection via uploaded samples | Samples are document blocks, not instructions; validator gates every output; nothing renders unvalidated |
| AI cost overrun | Refill path, Haiku patches, caching, per-org budget with Haiku fallback |
| Client data sent to Anthropic | Privacy policy update; no data retained beyond the API's standard retention |
| Dealers who rely on editing in Drive | Count them first (Google section, step 1); keep their flag on until chat editing covers what they do |
| PDF page breaks on long tables | Print CSS rules in the base styles; check real 10+ line proposals in phase 3 |

## Open questions

- **Model defaults per org tier:** whether larger orgs get Sonnet for edits too.
