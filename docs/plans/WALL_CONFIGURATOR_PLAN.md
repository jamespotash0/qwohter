# Operable Wall Configurator Plan

> **Status:** Not implemented. Design only. Feeds the wizard for
> [PROPOSAL_ENGINE_PLAN.md](PROPOSAL_ENGINE_PLAN.md).

## Why this exists again

Commit `84379e35` (Aug 2026) removed the product catalog, because contract furniture arrives already
configured and priced by CET, Giza and the like. Qwohter now focuses on **operable walls**, where that
isn't true. On a real job:

- **The dealer configures the wall** (series, model, panel configuration, track layout, seals, jamb,
  finish, STC). **The manufacturer then confirms and quotes it.**
- **Price = the manufacturer's material quote + the dealer's labor, freight and markup.**

So the wizard is the configurator, and it needs to know which options are valid. Two things are different
from August:

1. **Nobody builds the catalog by hand.** The AI drafts it from manufacturer documents, every fact cites
   its source page, and a person approves it.
2. **No price books.** Prices come from each job's manufacturer quote, so there are no quarterly price
   books to track.

There are a handful of operable wall manufacturers (Kwik-Wall, Hufcor, Modernfold, Skyfold…), not dozens.

## How it works

1. **The AI drafts the graph and the rules** from manufacturer documents: product guides, spec sheets,
   CSI spec sections, STC test reports. Each fact is linked to its source page through Claude citations
   (document, page, quoted text).
2. **Someone on the team reviews and approves them.** Nothing reaches the wizard until it's approved.
3. **The wizard shows only valid options at each step**, from the approved data. This is ordinary code,
   so it behaves the same way every time.
4. **A rule checker validates the full configuration** before a quote or proposal is generated.
5. **The AI sits on top for the flexible parts:**
   - turning a spec section or an architect's email into a starting configuration;
   - flagging conflicts, e.g. the spec requires STC 56 but the chosen model tops out at 52;
   - answering questions, with citations.

## The graph: plain tables, not a graph database

```
mfr_documents     id, manufacturer, storage_path, title, doc_date, page_count, status
wall_nodes        id, manufacturer, kind, key, label, parent_id, attrs jsonb, status, citation
                  kind: series | model | option_group | option_value
                  attrs: e.g. { stc: 56, max_height_in: 360, thickness_in: 4 }
wall_rules        id, manufacturer, kind, when jsonb, then jsonb, message, severity, status, citation
graph_versions    id, manufacturer, published_at, published_by, notes
citation          { document_id, page, quote }  (every node and rule carries one)
status            draft | approved | rejected
```

The wizard reads the latest **published** version. Approving facts doesn't change live data until someone
publishes, so a half-reviewed catalog never reaches users.

### Rule language: small and closed

Rules are JSON that code evaluates. The AI drafts them in this shape and a validator rejects anything else.

| Kind | Example |
|---|---|
| `allowed` | when `model = 3030GL` → `track_layout ∈ {hinged-pair-straight-line}` |
| `range` | when `model = 3020` → `height_in ≤ 360` |
| `requires` | when `pocket_doors ≠ none` → `stacking` must be set |
| `excludes` | when `insulation = none` → `stc ∉ {56}` |
| `default` | when `series = 3000` → `vertical_seals = tongue-and-groove` |

`severity` is `error` (blocks generation) or `warning` (shown, doesn't block). Every rule shows its
message and its citation, so "why can't I pick this?" always has an answer with a page reference.

Dimensions are stored as inches and formatted (`48'-2"`) by code, so range rules compare numbers.

## Who approves

Manufacturer facts are the same for every dealer, and there are few manufacturers. So:

- **A shared library per manufacturer**, drafted by the AI and approved by Qwohter staff (super admin).
- **Per-org overrides** on top: hide options a dealer doesn't sell, add a local default. Dealers don't
  edit manufacturer facts.

## Wizard and rule checker

- Each wall step shows the option groups of the chosen model, filtered by `allowed`, `range`, `excludes`
  given the selections so far. Invalid options are hidden, or shown disabled with the reason.
- The same evaluator runs over the whole configuration before the engine drafts, and before
  send-for-signature. Errors block, with a fix link to the step. A warning can be acknowledged.
- The configuration is stored as option **ids** (stable) and rendered with **labels** (the
  manufacturer's wording), so the proposal engine's slots read exactly as the manufacturer writes them.

## Manufacturer quote and price

- The dealer sends the configuration to the manufacturer as usual. The quote comes back and is imported
  through [PORTAL_CONNECTOR_PLAN.md](PORTAL_CONNECTOR_PLAN.md): paste, drop or forward → extraction with
  citations → confirm.
- **Cross-check:** the imported quote is compared with the wizard's configuration (model, size, options,
  STC). Differences are flagged with both sources cited. They never block, because the manufacturer may
  have substituted something on purpose.
- The quoted material price goes into the Pricing tab. Labor, freight and markup are added there, and
  `calculate.ts` produces the sell price. The graph holds no prices.

## AI on top

| Task | Input | Output | Guard |
|---|---|---|---|
| Draft graph and rules | Manufacturer PDFs | Draft nodes and rules with citations | Rule-language validator; human approval; publish step |
| Spec or email → configuration | CSI section, architect email, RFQ | Starting wall list with option **ids** | Structured output limited to published ids; then the rule checker |
| Conflict flags | Spec + configuration + manufacturer quote | List of disagreements, both sides cited | Warnings only |
| Questions | Approved graph + source documents | Answer with page citations | Read-only |

Models: Sonnet 5.5 for graph drafting (one-time per document, accuracy matters). Haiku 5.5 for spec →
configuration and flags, where the checker catches mistakes. Never Fable.

## Phases

| Phase | Ships | Done when |
|---|---|---|
| C1 | Tables, rule evaluator, rule-language validator; one manufacturer entered from the CWS proposal's own options. | The wizard shows only valid Kwik-Wall 3000 options, and the checker blocks a bad combination. |
| C2 | AI drafting from manufacturer PDFs with citations; review and publish screen (super admin). | A full Kwik-Wall product guide drafted, reviewed and published, with every fact linked to its page. |
| C3 | Spec or email → starting configuration; conflict flags against the manufacturer quote. | A real CSI section becomes a valid configuration with no manual option picking beyond review. |
| C4 | Per-org overrides; more manufacturers. | Second manufacturer published. |

C1 can run alongside the engine's phase 1. The engine works without the configurator (the wizard takes
free text, as in the prototype). The configurator makes its data correct.

## Risks

| Risk | Mitigation |
|---|---|
| AI drafts a wrong rule and blocks a valid configuration | Citation on every rule, human approval, publish step; an error rule can be overridden with a note on the job |
| Manufacturer documents go stale | `doc_date` on sources; re-draft a manufacturer from a new document and diff against the published version |
| Rule language too small for a real constraint | Start with the five kinds; add a kind only when a real document needs it. Until then the constraint becomes a `warning` with text |
| Becoming the August catalog again | No prices, no hand entry, a few manufacturers, and every fact traceable to a page |

## Open questions

- Which manufacturers dealers actually sell, to pick the first two.
- Whether manufacturers would share structured data directly, which would replace drafting from PDFs.
- Whether dealers need to configure products outside the graph (custom or one-off), and how that bypasses the checker.
