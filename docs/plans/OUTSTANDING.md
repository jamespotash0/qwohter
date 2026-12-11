# Outstanding

What's left to do, as of 2026-12-07. Remove an item when it ships.

## Before the new app goes live

Steps and order are in [DEPLOY_BID_QUOTING.md](../guides/DEPLOY_BID_QUOTING.md).

- [ ] **Anthropic API key:** set `ANTHROPIC_API_KEY` in the production Supabase secrets. Quote reading, the pricing chat, the
      dashboard assistant, Proposal Style and proposal documents all need it.
- [ ] **Finish sending and signing** proposals. In progress on `bid-quoting-work`, not merged yet.
      [Plan](../superpowers/plans/2026-12-06-send-and-sign.md)
- [ ] **PDF settings:** set `PDF_RENDER_URL` and `PDF_RENDER_SECRET` in Supabase and Vercel. Sending and Download PDF need them.
- [ ] **Crew database change:** test `20261207100000_crew_cost_per_person.sql` locally, then apply it to production before the
      new frontend. Saving a crew member fails without it.
- [ ] **Proposal editor, part 1:** on `feature/proposal-editor`. Apply `20261208100000_chat_variation.sql` before its functions and frontend.
      [Design](../superpowers/specs/2026-12-07-proposal-editor-design.md)
- [ ] **Several people on a site visit** (below), or accept that a visit takes one person for now.
- [ ] **Deploy the edge functions**, run the smoke test, merge to `main`, then run the two cleanup scripts.

## Tabled

- [ ] **Several people on a site visit.** Settings > Crew now lists individual people, but a visit can only be given one.
      Needs: pick several people, a double-booking check for each, everyone shown on the calendar, and a way to deactivate
      someone who leaves. Includes a database change.
- [ ] **AI price recommendations from similar past quotes.** Designed, not built. The limits (10 sent quotes, three similar)
      are agreed; the rest of the [design](../superpowers/specs/2026-12-06-similar-quotes-design.md) needs James's OK.

- [ ] **Per-manufacturer reading hints.** `manufacturer_profiles` was dropped (2026-12-13): no screen filled its notes. If quote
      reading needs per-brand hints ("Hufcor puts STC in column F"), take them from a Knowledge article about that manufacturer,
      matched after classification on the manufacturer the reader found, not from a separate table.

## Not started

- [ ] **Sign a change order online.** Change orders are approved by the dealer today; the customer gets the PDF. Needs `send-quote`,
      `record_quote_send`, `accept_quote_signature` and the signing page to accept a won proposal.
- [ ] **Proposal editor: the independent review** of part 1 never finished. Do it before launch.

- [ ] **Proposal editor, part 2:** copy or rename a variation, open old versions (view only), Download PDF on the Proposals list.
- [ ] **Proposal editor, part 3:** pricing files, fixing a line by chat, job details carried over from the dashboard, a visible sample
      list in Knowledge.
- [ ] **Knowledge as a help center:** articles with text and files, so the AI can quote from manufacturer specs and SOPs.
      [Design](../superpowers/specs/2026-12-07-knowledge-help-center-design.md), approved. Part 1 (articles, files, search) is being built; parts 2 (SOP rules)
      and 3 (spec checks) wait for send-and-sign. Part 2 needs a real SOP to test with.
- [ ] **Knowledge > Rates:** usual markups, permits and similar. Only proposed. Decide whether a saved rate or past quotes win
      when both exist; the suggestion is the saved rate, with the difference shown.
- [ ] **Leads page** for PlanHub and BuildingConnected invites. First step: 10 to 20 real invites to test with.
      [Plan](LEADS_PLAN.md)
- [ ] **Drop the old form tables.** The code is gone; `forms`, `document_templates`, `form_document_templates` and `proposal_documents` remain. Drop `proposals.form_id` first: its foreign key to `forms` is `ON DELETE CASCADE`, so deleting forms rows deletes proposals.

## Ideas with a plan, no date

Knowledge > Products (the dealer's own items and prices; not relevant right now) ·
[Client portal](CLIENT_PORTAL_PLAN.md) · [Email coordinator](COORDINATOR_AGENT_PLAN.md) ·
[Portal connector](PORTAL_CONNECTOR_PLAN.md) · [Wall configurator](WALL_CONFIGURATOR_PLAN.md) ·
[Faster permissions](PERMISSIONS_BITMASK_PLAN.md)
