# Proposals that match the dealer's samples

Date: 2026-12-11. Status: draft for review.

## Intent

A generated proposal should look effectively identical to the dealer's own sample proposals (today: Google Docs exported to PDF and uploaded in Knowledge → Proposal Style). Only the job's facts and the AI's wording change. The AI should be able to finish the document end to end; when someone needs to change it, they can type into it directly or ask the AI in the chat.

Reference: CWS samples (Brookfield OLP, Church of the Epiphany, Condor Capital, "CWS Template"). Against them, P1005 (2026-12-11) showed four gaps:

| | Sample | Generated today | Cause |
|---|---|---|---|
| Typeface | Times-style serif | Open Sans | `print.ts` forces Open Sans on every element with `!important` |
| Label alignment | "Date:", "Phone:" right-aligned to their values | All left | `print.ts` forces `text-align: left !important` |
| Header | Contact, Email, Address, Phone, Website; BILLED TO block; Job Location | Address, website | No slots for contact person, email, billed-to address |
| Scope | Per-wall spec strip (Wall A · type · size · panel count · panel type · qty), then PANELS / TRACK / SUPPORT STRUCTURE paragraphs naming series, model, finishes, STC | One generic item table | Engine allows one item table; prompt bans naming products or typing numbers in prose |

Also: hand edits run the model's checks, so a person typing "STC 52" is refused as a typed number.

## Goals

- Same fonts, sizes, alignment, header layout and section structure as the samples.
- The AI writes the scope the way the samples do, per wall, with real product facts.
- No invented spec reaches a customer unseen: every fact the AI writes traces to the quote.
- Hand-typed text is the dealer's own and isn't held to the model's rules, so a person can correct or add a spec by typing.

## Non-goals

- Richer hand editing (formatting bar, adding or moving sections by hand). Dealers want a branded quote, not an editor; the chat covers structural changes. Later, if asked for.
- Notion-style editing (drag handles, slash menus). Ruled out: a block editor can't hold the samples' layout.
- Generating Google Docs or Word files. The engine replaced Google Docs; the signed PDF must be the document the app controls.
- A house design owned by Qwohter. The samples are the design.

## Anti-goals

- Any change to how amounts, price rows, payment terms or the closing legal text are produced: code-owned, locked.
- Any change to signing: the signature block, its 10pt Open Sans line, PDF hashing and tamper checks stay as they are.
- Text that CSS can hide, move or shrink.

## Constraints

- Printing is Chrome via `/api/render-pdf` with the network blocked; fonts must be embedded as data: URIs (`api/_fonts.ts`).
- Pagination must be identical everywhere: only embedded fonts, never system fonts.
- `quote-css.ts` CSS allowlist and the HTML tag/attribute allowlist stay the security boundary; widen them only as listed below.
- Files under 500 lines (CLAUDE.md).

## Approaches

1. **Upgrade the current HTML template engine (chosen).** Keep templates as the design source; loosen fonts and alignment, add slots, let the AI write grounded per-wall prose, and make in-place editing rich. Signing and money paths are untouched.
2. **Rebuild on a document editor (TipTap).** Best editing, but it can't reproduce the samples' design and would mean rebuilding printing, signature placement and tamper hashing. Rejected by James: not design-flexible.
3. **Embed the dealer's Google Doc and have the AI edit it through the Docs API.** Perfect fidelity and full editing, and editing in place would avoid the old template's failures (fixed wall count, regeneration overwriting hand edits). But embedding the editor is unproven, every dealer must connect Google, anyone can type over amounts before signing, and the AI's edits are index-based and clumsy. Considered on 2026-12-11 and set aside: dealers want a branded quote, not a particular editor.

## Design

### 1. Fonts

- Embed metric-compatible open fonts beside Open Sans: Tinos (Times New Roman), Arimo (Arial/Helvetica), Carlito (Calibri), Caladea (Cambria). Regular, bold, italic, bold italic, subset like Open Sans today.
- `print.ts` stops forcing Open Sans on the body. Default stays Open Sans; a template may set `font-family` to one of the embedded families. Any other family name falls back to the default (no system fonts).
- The model is told the families and their Word/Docs equivalents so it picks the one the sample uses.
- The signature block keeps its own 10pt Open Sans `@layer` rules.

### 2. Alignment and colour

- Drop the forced `text-align: left` for headings, paragraphs and cells: allow left, right and center. `justify` stays off (it shifts words between machines).
- Keep the dark-text and light-background limits. They already allow the samples' blue link colour; check the website link renders blue.

### 3. Header slots

Add `company.contactName`, `company.email` (the dealer's contact for this proposal: the proposal creator, falling back to the org's), and `info.clientAddress` (the linked contact's or company's address). Same `data-if` rule as other optional slots. Where the data lives is the builder's call; it must come from existing records, not new typing.

### 4. Per-wall scope written by the AI, checked against the quote

- Wall lines (operable wall products, not accessories, freight or labor) get AI-written content per job:
  - a spec strip, from the line's own fields (tag, type, size, panel count, panel type, quantity);
  - the sample's sections (e.g. PANELS, TRACK, SUPPORT STRUCTURE), written like the sample for this wall.
- This content is job data saved with the render, not template text. The template places it with a slot (e.g. `{{item.spec}}`) in a per-wall repeat, so the design stays the sample's.
- **Grounding check (code):** every number (digits, number words, feet-inches, fractions) and every product or maker term the AI writes must appear in that wall's quote data (description, options, model, manufacturer, dimensions). A miss goes back to the model like any other check failure. Untraceable facts never save.
- The rest of the prose rules stay: no amounts, tax, freight, discounts or terms in AI prose.
- The model writes facts only when the quote has them; a sample section with no matching data is left out of that wall.

### 5. Hand editing

- Editing stays as it is: double-click a part, type, Enter saves.
- Hand-typed text is exempt from the model-only rules (typed numbers, banned words). It is marked as the dealer's, and later AI rewrites keep it unless the request is about it.
- Amounts, item and price rows, and closing legal text stay locked to typing.

### 6. Asking the AI

Unchanged: chat requests patch blocks, show Keep/Undo per change. They now can write grounded spec prose too.

## Left to the builder

- Exact font files and subsetting; total bundle size check on the render function.
- How wall lines are told from accessories (there is line classification in bid ingest).
- How the grounding check normalizes units and number words.
- Where per-wall content is stored on the render, and how it survives a price change (regenerate only walls whose lines changed).

## Success

Generate from the CWS samples for a real quote, print it, and put it beside Brookfield OLP: same typeface, same header layout, same per-wall spec strip and sections, facts matching the quote. A person can type "STC 56" into a paragraph and send without asking the AI.
